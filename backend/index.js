import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const uploadsDir = path.join(rootDir, 'uploads');
const defaultOutputsDir = path.join(rootDir, 'outputs');
const whisperModelsDir = path.join(rootDir, 'models', 'faster-whisper');
const transcribeScript = path.join(__dirname, 'transcribe.py');
let outputDir = defaultOutputsDir;
let activeBatchDir = null;

await fs.mkdir(uploadsDir, { recursive: true });
await fs.mkdir(outputDir, { recursive: true });
await fs.mkdir(whisperModelsDir, { recursive: true });

const app = express();
app.use(express.json());

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname);
      const base = cleanName(path.basename(file.originalname, ext));
      cb(null, `${Date.now()}-${crypto.randomUUID()}-${base}${ext}`);
    }
  })
});

const presets = {
  high: {
    label: 'Alta qualidade',
    crf: '18',
    audio: '320k',
    vertical: null
  },
  balanced: {
    label: 'Equilibrado',
    crf: '23',
    audio: '192k',
    vertical: null
  },
  small: {
    label: 'Arquivo leve',
    crf: '28',
    audio: '128k',
    vertical: null
  },
  reels4k: {
    label: 'Reels 4K vertical',
    crf: '20',
    audio: '256k',
    vertical: { width: 2160, height: 3840 }
  },
  reels1080: {
    label: 'Reels 1080p vertical',
    crf: '23',
    audio: '192k',
    vertical: { width: 1080, height: 1920 }
  }
};

const subtitleModels = {
  fast: { label: 'Rápido', model: 'base' },
  balanced: { label: 'Equilibrado', model: 'small' },
  accurate: { label: 'Preciso', model: 'medium' }
};

const jobs = [];
const clients = new Set();
let processing = false;

app.post('/api/upload', upload.array('videos'), (req, res) => {
  const defaultPreset = presets[req.body?.preset] ? req.body.preset : 'balanced';
  const defaultSuppressSilence = req.body?.suppressSilence === 'true';
  const defaultGenerateSrt = req.body?.generateSrt === 'true';
  const defaultGenerateTxt = req.body?.generateTxt === 'true';
  const defaultSubtitleModel = subtitleModels[req.body?.subtitleModel] ? req.body.subtitleModel : 'balanced';
  const lastModifiedValues = Array.isArray(req.body?.lastModified) ? req.body.lastModified : [req.body?.lastModified];
  const created = req.files.map((file, index) => {
    const originalModifiedTime = parseUploadTimestamp(lastModifiedValues[index]);
    const job = {
      id: crypto.randomUUID(),
      originalName: file.originalname,
      originalSize: file.size,
      originalModifiedTime,
      inputPath: file.path,
      status: 'aguardando',
      progress: 0,
      hasRealProgress: false,
      progressIndeterminate: false,
      etaSeconds: null,
      preset: defaultPreset,
      suppressSilence: defaultSuppressSilence,
      generateSrt: defaultGenerateSrt,
      generateTxt: defaultGenerateTxt,
      subtitleModel: defaultSubtitleModel,
      outputFileName: null,
      outputPath: null,
      outputBatchDir: null,
      subtitlePath: null,
      subtitleFileName: null,
      transcriptPath: null,
      transcriptFileName: null,
      outputSize: null,
      sizeDelta: null,
      error: null,
      phase: null,
      createdAt: new Date().toISOString()
    };
    jobs.push(job);
    return publicJob(job);
  });

  broadcast();
  res.json({ jobs: created });
});

app.get('/api/jobs', (_req, res) => {
  res.json({ jobs: jobs.map(publicJob), overall: overallProgress() });
});

app.patch('/api/jobs/:id', (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Arquivo não encontrado na fila.' });
  if (job.status !== 'aguardando') {
    return res.status(409).json({ error: 'Só é possível alterar vídeos que ainda estão aguardando.' });
  }

  if (req.body?.preset !== undefined) {
    if (!presets[req.body.preset]) return res.status(400).json({ error: 'Preset inválido.' });
    job.preset = req.body.preset;
  }

  if (req.body?.suppressSilence !== undefined) {
    job.suppressSilence = Boolean(req.body.suppressSilence);
  }

  if (req.body?.generateSrt !== undefined) {
    job.generateSrt = Boolean(req.body.generateSrt);
  }

  if (req.body?.generateTxt !== undefined) {
    job.generateTxt = Boolean(req.body.generateTxt);
  }

  if (req.body?.subtitleModel !== undefined) {
    if (!subtitleModels[req.body.subtitleModel]) return res.status(400).json({ error: 'Modelo de legenda inválido.' });
    job.subtitleModel = req.body.subtitleModel;
  }

  broadcast();
  res.json({ job: publicJob(job) });
});

app.delete('/api/jobs/:id', async (req, res) => {
  const index = jobs.findIndex((job) => job.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: 'Arquivo não encontrado na fila.' });

  const job = jobs[index];
  if (job.status === 'convertendo') {
    job.cancelRequested = true;
    job.status = 'cancelado';
    job.phase = null;
    job.etaSeconds = null;
    job.error = 'Conversão cancelada pelo usuário.';
    stopJobProcess(job);
    broadcast();
    return res.json({ ok: true });
  }

  jobs.splice(index, 1);
  if (job.status === 'aguardando') {
    await fs.rm(job.inputPath, { force: true }).catch(() => {});
  }
  broadcast();
  res.json({ ok: true });
});

app.delete('/api/jobs', async (_req, res) => {
  const removable = new Set(['aguardando', 'concluido']);
  const removed = jobs.filter((job) => removable.has(job.status));

  for (let index = jobs.length - 1; index >= 0; index -= 1) {
    if (removable.has(jobs[index].status)) jobs.splice(index, 1);
  }

  await Promise.all(
    removed.filter((job) => job.status === 'aguardando').map((job) => fs.rm(job.inputPath, { force: true }).catch(() => {}))
  );

  broadcast();
  res.json({ ok: true, removed: removed.length });
});

app.post('/api/convert', async (_req, res) => {
  const waiting = jobs.filter((job) => job.status === 'aguardando');

  if (!waiting.length) {
    return res.status(400).json({ error: 'Não há arquivos aguardando na fila.' });
  }

  for (const job of waiting) {
    if (!presets[job.preset]) job.preset = 'balanced';
    if (!subtitleModels[job.subtitleModel]) job.subtitleModel = 'balanced';
    job.error = null;
  }

  processQueue();
  broadcast();
  res.json({ ok: true });
});

app.get('/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });
  res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
  clients.add(res);
  req.on('close', () => clients.delete(res));
});

app.post('/api/reveal/:id', (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);
  if (!job || job.status !== 'concluido' || !job.outputPath) {
    return res.status(404).json({ error: 'Arquivo convertido não encontrado.' });
  }

  const child = revealPath(job.outputBatchDir || path.dirname(job.outputPath));
  child.on('error', () => res.status(500).json({ error: 'Não foi possível abrir a pasta do arquivo.' }));
  child.on('spawn', () => res.json({ ok: true }));
});

app.post('/api/open-output', (_req, res) => {
  const child = spawn('open', [outputDir], { stdio: 'ignore' });
  child.on('error', () => res.status(500).json({ error: 'Não foi possível abrir a pasta de saída.' }));
  child.on('spawn', () => res.json({ ok: true }));
});

app.get('/api/settings', (_req, res) => {
  res.json({ outputDir });
});

app.post('/api/select-output', async (_req, res) => {
  try {
    const selected = await chooseOutputDirectory();
    outputDir = selected;
    await fs.mkdir(outputDir, { recursive: true });
    res.json({ outputDir });
  } catch (error) {
    res.status(error.cancelled ? 400 : 500).json({
      error: error.cancelled ? 'Seleção de pasta cancelada.' : 'Não foi possível escolher a pasta de saída.'
    });
  }
});

app.get('/api/tools', async (_req, res) => {
  const [ffmpeg, ffprobe, autoEditor] = await Promise.all([
    commandExists('ffmpeg', ['-version']),
    commandExists('ffprobe', ['-version']),
    commandExists('auto-editor', ['--version'])
  ]);
  const fasterWhisper = await hasFasterWhisper();
  res.json({ ffmpeg, ffprobe, autoEditor, fasterWhisper });
});

app.listen(3001, '127.0.0.1', () => {
  console.log('Backend em http://127.0.0.1:3001');
});

async function processQueue() {
  if (processing) return;
  processing = true;
  activeBatchDir = await createQueueOutputDir();

  try {
    while (true) {
      const job = jobs.find((item) => item.status === 'aguardando' && item.preset);
      if (!job) break;
      await convertJob(job, activeBatchDir);
    }
  } finally {
    activeBatchDir = null;
    processing = false;
  }
}

async function convertJob(job, batchDir) {
  const preset = presets[job.preset] || presets.balanced;
  const startedAt = Date.now();
  let tempPath = null;

  try {
    await requireCommand('ffmpeg', ['-version'], 'FFmpeg não encontrado. Instale com: brew install ffmpeg');
    await requireCommand('ffprobe', ['-version'], 'FFprobe não encontrado. Instale o pacote FFmpeg com: brew install ffmpeg');

    job.status = 'convertendo';
    job.progress = 0;
      job.hasRealProgress = false;
      job.progressIndeterminate = Boolean(job.suppressSilence);
      job.phase = job.suppressSilence ? 'analisando áudio' : 'convertendo vídeo';
      job.etaSeconds = null;
      job._progressStartedMs = null;
      broadcast();

    let sourcePath = job.inputPath;
    if (job.suppressSilence) {
      await requireCommand('auto-editor', ['--version'], 'auto-editor não encontrado. Instale com: pipx install auto-editor');
      tempPath = await uniqueTempPath(job.originalName, 'silencios-cortados');
      await runAutoEditor(job.inputPath, tempPath, job);
      sourcePath = tempPath;
      job.progress = 0;
      job.hasRealProgress = false;
      job.progressIndeterminate = false;
      job.phase = 'convertendo vídeo';
      broadcast();
    }

    const duration = await probeDuration(sourcePath);
    const outputPath = await uniqueOutputPath(job.originalName, batchDir);
    job.outputPath = outputPath;
    job.outputFileName = path.basename(outputPath);
    job.outputBatchDir = batchDir;

    await runFfmpeg(sourcePath, outputPath, preset, duration, job, startedAt, 0);

    if (job.generateSrt || job.generateTxt) {
      await generateSubtitles(outputPath, duration, job);
    }

    await preserveOutputTimestamps(job, outputPath);

    const outputStat = await fs.stat(outputPath);
    job.outputSize = outputStat.size;
    job.sizeDelta = job.outputSize - job.originalSize;
    job.status = 'concluido';
    job.progress = 100;
    job.hasRealProgress = true;
    job.progressIndeterminate = false;
    job.phase = null;
    job.etaSeconds = null;
    broadcast();
  } catch (error) {
    job.status = job.cancelRequested ? 'cancelado' : 'erro';
    job.error = job.cancelRequested ? 'Conversão cancelada pelo usuário.' : error.message || 'Erro inesperado durante a conversão.';
    job.phase = null;
    job.progressIndeterminate = false;
    job.etaSeconds = null;
    if (job.cancelRequested && job.outputPath) {
      await fs.rm(job.outputPath, { force: true }).catch(() => {});
      job.outputPath = null;
      job.outputFileName = null;
      if (job.subtitlePath) await fs.rm(job.subtitlePath, { force: true }).catch(() => {});
      if (job.transcriptPath) await fs.rm(job.transcriptPath, { force: true }).catch(() => {});
      job.subtitlePath = null;
      job.subtitleFileName = null;
      job.transcriptPath = null;
      job.transcriptFileName = null;
    }
    broadcast();
  } finally {
    job.activeProcess = null;
    if (tempPath) await fs.rm(tempPath, { force: true }).catch(() => {});
  }
}

async function generateSubtitles(videoPath, duration, job) {
  const basePath = videoPath.replace(/\.[^.]+$/, '');
  const audioPath = await uniqueTempPath(job.originalName, 'legenda-audio', '.wav');
  const srtPath = `${basePath}.srt`;
  const txtPath = job.generateTxt ? `${basePath}.txt` : null;

  job.phase = 'extraindo áudio para legenda';
  job.progress = 0;
  job.hasRealProgress = false;
  job.progressIndeterminate = true;
  job.etaSeconds = null;
  job._progressStartedMs = null;
  broadcast();

  try {
    await ensureFasterWhisper(job);
    await extractAudioForTranscription(videoPath, audioPath, job);

    job.phase = 'gerando legenda';
    job.progress = 0;
    job.hasRealProgress = false;
    job.progressIndeterminate = true;
    job.etaSeconds = null;
    job._progressStartedMs = null;
    broadcast();

    await runTranscription(audioPath, srtPath, txtPath, duration, job);

    job.subtitlePath = srtPath;
    job.subtitleFileName = path.basename(srtPath);
    if (txtPath) {
      job.transcriptPath = txtPath;
      job.transcriptFileName = path.basename(txtPath);
    }
  } finally {
    await fs.rm(audioPath, { force: true }).catch(() => {});
  }
}

async function extractAudioForTranscription(videoPath, audioPath, job) {
  await runProcess(
    'ffmpeg',
    ['-y', '-hide_banner', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audioPath],
    {
      job,
      errorHint: 'FFmpeg falhou ao extrair o áudio para legenda.'
    }
  );
}

async function runTranscription(audioPath, srtPath, txtPath, duration, job) {
  const model = subtitleModels[job.subtitleModel]?.model || subtitleModels.balanced.model;
  const args = [
    transcribeScript,
    '--audio',
    audioPath,
    '--srt',
    srtPath,
    '--model',
    model,
    '--duration',
    String(duration || 0),
    '--models-dir',
    whisperModelsDir
  ];
  if (txtPath) args.push('--txt', txtPath);

  const handleOutput = createWhisperProgressHandler(job);
  await runProcess(getPythonCommand(), args, {
    job,
    onStdout: handleOutput,
    onStderr: handleOutput,
    errorHint: 'faster-whisper falhou ao gerar a legenda.'
  });
}

async function runAutoEditor(inputPath, outputPath, job) {
  const help = await collectCommand('auto-editor', ['--help']).catch(() => '');
  const args = [inputPath, '-o', outputPath];
  const handleAutoEditorOutput = createAutoEditorProgressHandler(job);
  const phaseTimers = [
    setTimeout(() => setAutoEditorPhase(job, 'detectando silêncios'), 1200),
    setTimeout(() => setAutoEditorPhase(job, 'renderizando vídeo'), 4200)
  ];

  if (help.includes('--no-open')) args.push('--no-open');
  if (help.includes('--margin')) args.push('--margin', '0.2sec');
  if (help.includes('--edit')) args.push('--edit', 'audio:threshold=0.03');
  else if (help.includes('--silent-threshold')) args.push('--silent-threshold', '0.03');

  try {
    await runProcess('auto-editor', args, {
      job,
      onStdout: handleAutoEditorOutput,
      onStderr: handleAutoEditorOutput,
      errorHint: 'auto-editor falhou ao suprimir silêncios. Confira se a versão instalada aceita os parâmetros usados.'
    });
  } finally {
    for (const timer of phaseTimers) clearTimeout(timer);
  }
}

async function runFfmpeg(inputPath, outputPath, preset, duration, job, baseProgress) {
  const filter = preset.vertical
    ? `scale=${preset.vertical.width}:${preset.vertical.height}:force_original_aspect_ratio=increase,crop=${preset.vertical.width}:${preset.vertical.height},setsar=1`
    : 'scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1';

  const args = [
    '-y',
    '-hide_banner',
    '-i',
    inputPath,
    '-map',
    '0:v:0',
    '-map',
    '0:a?',
    '-vf',
    filter,
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    preset.crf,
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    preset.audio,
    '-movflags',
    '+faststart',
    '-map_metadata',
    '-1',
    ...(job.originalModifiedTime ? ['-metadata', `creation_time=${new Date(job.originalModifiedTime).toISOString()}`] : []),
    '-metadata:s:v:0',
    'rotate=0',
    outputPath
  ];

  await runProcess('ffmpeg', args, {
    job,
    onStderr: (chunk) => {
      const text = chunk.toString();
      const seconds = parseFfmpegTime(text);
      if (!seconds || !duration) return;

      const ffmpegPercent = Math.max(0, Math.min(100, (seconds / duration) * 100));
      job.hasRealProgress = true;
      job.progressIndeterminate = false;
      job.progress = clampProgress(
        Math.max(clampProgress(job.progress), Math.round(baseProgress + ffmpegPercent * ((100 - baseProgress) / 100)))
      );
      updateEta(job, baseProgress + 2);
      broadcast();
    },
    beforeStart: () => {
      job.progress = 0;
      job.hasRealProgress = false;
      job.progressIndeterminate = false;
      job._progressStartedMs = null;
    },
    errorHint: 'FFmpeg falhou ao converter este arquivo.'
  });
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    options.beforeStart?.();
    const child = spawn(command, args, { detached: true });
    if (options.job) options.job.activeProcess = child;
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      options.onStdout?.(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      options.onStderr?.(chunk);
    });

    child.on('error', (error) => reject(new Error(`${command} não pôde ser executado: ${error.message}`)));
    child.on('close', (code) => {
      if (options.job?.cancelRequested) return reject(new Error('Conversão cancelada pelo usuário.'));
      if (code === 0) return resolve();
      const tail = stderr.trim().split('\n').slice(-6).join('\n');
      reject(new Error(`${options.errorHint || `${command} terminou com erro.`}${tail ? `\n${tail}` : ''}`));
    });
  });
}

function createAutoEditorProgressHandler(job) {
  let buffer = '';
  let lastProgress = null;

  return (chunk) => {
    buffer += chunk.toString();
    const parts = buffer.split(/\r|\n/);
    buffer = parts.pop() || '';

    for (const line of [...parts, buffer]) {
      if (!line.trim()) continue;
      updateAutoEditorPhase(job, line);

      const progress = parseAutoEditorProgress(line);
      if (progress === null || progress === lastProgress) continue;

      lastProgress = progress;
      job.progress = progress;
      job.hasRealProgress = true;
      job.progressIndeterminate = false;
      updateEta(job, 2);
      broadcast();
    }
  };
}

function createWhisperProgressHandler(job) {
  let buffer = '';
  let lastProgress = null;

  return (chunk) => {
    buffer += chunk.toString();
    const parts = buffer.split(/\r|\n/);
    buffer = parts.pop() || '';

    for (const line of [...parts, buffer]) {
      const text = line.trim();
      if (!text) continue;

      if (text.startsWith('PHASE ')) {
        job.phase = text.replace('PHASE ', '').trim() || 'gerando legenda';
        job.progressIndeterminate = !job.hasRealProgress;
        broadcast();
        continue;
      }

      const match = text.match(/^PROGRESS\s+(\d{1,3})/);
      if (!match) continue;

      const progress = clampProgress(Number(match[1]));
      if (progress === lastProgress) continue;

      lastProgress = progress;
      job.progress = progress;
      job.hasRealProgress = true;
      job.progressIndeterminate = false;
      updateEta(job, 2);
      broadcast();
    }
  };
}

function updateEta(job, minProgress = 2) {
  job.progress = clampProgress(job.progress);
  if (!job.hasRealProgress || job.progress <= minProgress || job.progress >= 100) {
    job.etaSeconds = null;
    return;
  }

  job._progressStartedMs ??= Date.now();
  const elapsed = (Date.now() - job._progressStartedMs) / 1000;
  if (elapsed < 2) return;

  const remainingRatio = (100 - job.progress) / Math.max(job.progress, 1);
  job.etaSeconds = Math.max(0, Math.round(elapsed * remainingRatio));
}

function updateAutoEditorPhase(job, chunk) {
  const text = chunk.toString().toLowerCase();
  if (/render|write|export|mux|ffmpeg|output/.test(text)) {
    setAutoEditorPhase(job, 'renderizando vídeo');
  } else if (/silent|threshold|cut|clip|timeline|edit/.test(text)) {
    setAutoEditorPhase(job, 'detectando silêncios');
  } else if (/audio|analy|parse|read|probe/.test(text)) {
    setAutoEditorPhase(job, 'analisando áudio');
  }
}

function setAutoEditorPhase(job, phase) {
  if (job.cancelRequested || job.status !== 'convertendo' || job.phase === phase) return;
  const order = ['analisando áudio', 'detectando silêncios', 'renderizando vídeo'];
  if (order.indexOf(phase) < order.indexOf(job.phase)) return;
  job.phase = phase;
  job.progressIndeterminate = !job.hasRealProgress;
  broadcast();
}

function parseAutoEditorProgress(text) {
  const matches = [...text.matchAll(/(?:^|[^\d.])(\d{1,3}(?:\.\d+)?)\s*%/g)];
  if (!matches.length) return null;

  const value = Number(matches.at(-1)[1]);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return Math.round(value);
}

function clampProgress(value) {
  const progress = Number(value);
  if (!Number.isFinite(progress)) return 0;
  return Math.max(0, Math.min(100, progress));
}

function stopJobProcess(job) {
  const child = job.activeProcess;
  if (!child || child.killed || !child.pid) return;

  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }

  setTimeout(() => {
    if (child.killed) return;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  }, 2500).unref();
}

function parseFfmpegTime(text) {
  const match = text.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

async function probeDuration(filePath) {
  const output = await collectCommand('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    filePath
  ]);
  const duration = Number(output.trim());
  return Number.isFinite(duration) && duration > 0 ? duration : null;
}

function collectCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args);
    let output = '';
    let error = '';
    child.stdout.on('data', (chunk) => (output += chunk.toString()));
    child.stderr.on('data', (chunk) => (error += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(output || error) : reject(new Error(error || `${command} falhou.`))));
  });
}

async function requireCommand(command, args, message) {
  const ok = await commandExists(command, args);
  if (!ok) throw new Error(message);
}

async function hasFasterWhisper() {
  return commandExists(getPythonCommand(), ['-c', 'import faster_whisper']);
}

async function ensureFasterWhisper(job) {
  if (await hasFasterWhisper()) return;

  job.phase = 'instalando faster-whisper';
  job.progressIndeterminate = true;
  job.hasRealProgress = false;
  broadcast();

  await runProcess(getPythonCommand(), ['-m', 'pip', 'install', '--user', 'faster-whisper'], {
    job,
    errorHint: 'Não foi possível instalar faster-whisper automaticamente. Instale com: python3 -m pip install --user faster-whisper'
  });
}

function getPythonCommand() {
  return process.env.PYTHON || 'python3';
}

function commandExists(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args);
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
  });
}

async function uniqueOutputPath(originalName, targetDir = outputDir) {
  const ext = '.mp4';
  const base = cleanName(path.basename(originalName, path.extname(originalName)));
  let candidate = path.join(targetDir, `${base}${ext}`);
  let index = 1;

  while (await exists(candidate)) {
    candidate = path.join(targetDir, `${base}-${index}${ext}`);
    index += 1;
  }

  return candidate;
}

async function createQueueOutputDir() {
  const baseName = `Fila-${formatFolderTimestamp(new Date())}`;
  let candidate = path.join(outputDir, baseName);
  let index = 1;

  while (await exists(candidate)) {
    candidate = path.join(outputDir, `${baseName}-${index}`);
    index += 1;
  }

  await fs.mkdir(candidate, { recursive: true });
  return candidate;
}

function formatFolderTimestamp(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

function parseUploadTimestamp(value) {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return null;
  return timestamp;
}

async function preserveOutputTimestamps(job, filePath) {
  if (!job.originalModifiedTime) return;

  const date = new Date(job.originalModifiedTime);
  if (!Number.isFinite(date.getTime())) return;

  await fs.utimes(filePath, date, date).catch(() => {});

  if (process.platform === 'darwin') {
    await runSetFileDate(filePath, date).catch(() => {});
  }
}

function runSetFileDate(filePath, date) {
  const formatted = formatSetFileDate(date);
  return new Promise((resolve, reject) => {
    const child = spawn('SetFile', ['-d', formatted, '-m', formatted, filePath]);
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('SetFile falhou.'))));
  });
}

function formatSetFileDate(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function revealPath(filePath) {
  if (process.platform === 'darwin') {
    return spawn('open', [filePath], { stdio: 'ignore' });
  }

  if (process.platform === 'win32') {
    return spawn('explorer.exe', [filePath], { stdio: 'ignore' });
  }

  return spawn('xdg-open', [filePath], { stdio: 'ignore' });
}

function chooseOutputDirectory() {
  return new Promise((resolve, reject) => {
    const child = spawn('osascript', [
      '-e',
      'POSIX path of (choose folder with prompt "Escolha a pasta de saída dos vídeos convertidos")'
    ]);
    let output = '';
    let error = '';

    child.stdout.on('data', (chunk) => (output += chunk.toString()));
    child.stderr.on('data', (chunk) => (error += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0 && output.trim()) return resolve(path.resolve(output.trim()));
      const cancelled = /User canceled|cancelado/i.test(error);
      reject(Object.assign(new Error(error || 'Seleção cancelada.'), { cancelled }));
    });
  });
}

async function uniqueTempPath(originalName, suffix, ext = '.mp4') {
  const base = cleanName(path.basename(originalName, path.extname(originalName)));
  const cleanSuffix = cleanName(suffix).toLowerCase();
  let candidate = path.join(uploadsDir, `${Date.now()}-${base}-${cleanSuffix}${ext}`);
  let index = 1;

  while (await exists(candidate)) {
    candidate = path.join(uploadsDir, `${Date.now()}-${base}-${cleanSuffix}-${index}${ext}`);
    index += 1;
  }

  return candidate;
}

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function cleanName(value) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'video';
}

function publicJob(job) {
  const progress = clampProgress(job.status === 'concluido' ? 100 : job.progress);
  return {
    id: job.id,
    originalName: job.originalName,
    status: job.status,
    progress,
    hasRealProgress: job.hasRealProgress,
    progressIndeterminate: job.progressIndeterminate,
    etaSeconds: job.etaSeconds,
    preset: job.preset,
    suppressSilence: job.suppressSilence,
    generateSrt: job.generateSrt,
    generateTxt: job.generateTxt,
    subtitleModel: job.subtitleModel,
    outputFileName: job.outputFileName,
    outputBatchDir: job.outputBatchDir,
    subtitleFileName: job.subtitleFileName,
    transcriptFileName: job.transcriptFileName,
    originalSize: job.originalSize,
    outputSize: job.outputSize,
    sizeDelta: job.sizeDelta,
    error: job.error,
    phase: job.phase
  };
}

function overallProgress() {
  if (!jobs.length) return 0;
  const total = jobs.reduce((sum, job) => sum + clampProgress(job.status === 'concluido' ? 100 : job.progress), 0);
  return Math.round(total / jobs.length);
}

function snapshot() {
  return { jobs: jobs.map(publicJob), overall: overallProgress() };
}

function broadcast() {
  const data = `data: ${JSON.stringify(snapshot())}\n\n`;
  for (const client of clients) client.write(data);
}
