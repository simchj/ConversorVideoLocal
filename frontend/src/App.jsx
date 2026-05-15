import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Check,
  ChevronDown,
  Clock3,
  FolderOpen,
  FolderPlus,
  Loader2,
  Play,
  Plus,
  UploadCloud,
  X,
  XCircle
} from 'lucide-react';

const presets = [
  { id: 'high', label: 'Alta qualidade', detail: 'H.264 CRF 18, AAC 320k' },
  { id: 'balanced', label: 'Equilibrado', detail: 'H.264 CRF 23, AAC 192k' },
  { id: 'small', label: 'Arquivo leve', detail: 'H.264 CRF 28, AAC 128k' },
  { id: 'reels4k', label: 'Reels 4K vertical', detail: '2160x3840, CRF 20' },
  { id: 'reels1080', label: 'Reels 1080p vertical', detail: '1080x1920, CRF 23' }
];

const subtitleModels = [
  { id: 'fast', label: 'Rápido', detail: 'base' },
  { id: 'balanced', label: 'Equilibrado', detail: 'small' },
  { id: 'accurate', label: 'Preciso', detail: 'medium' }
];

const statusLabels = {
  aguardando: 'aguardando',
  convertendo: 'convertendo',
  concluido: 'concluído',
  erro: 'erro',
  cancelado: 'cancelado'
};

export default function App() {
  const [jobs, setJobs] = useState([]);
  const [overall, setOverall] = useState(0);
  const [preset, setPreset] = useState('balanced');
  const [suppressSilence, setSuppressSilence] = useState(false);
  const [generateSrt, setGenerateSrt] = useState(false);
  const [generateTxt, setGenerateTxt] = useState(false);
  const [subtitleModel, setSubtitleModel] = useState('balanced');
  const [completionSoundEnabled, setCompletionSoundEnabled] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [presetOpen, setPresetOpen] = useState(false);
  const [subtitleModelOpen, setSubtitleModelOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [tools, setTools] = useState(null);
  const [outputDir, setOutputDir] = useState('');
  const inputRef = useRef(null);
  const audioContextRef = useRef(null);
  const queueWasRunningRef = useRef(false);
  const completionSoundPlayedRef = useRef(false);

  const waitingCount = useMemo(() => jobs.filter((job) => job.status === 'aguardando').length, [jobs]);
  const converting = jobs.some((job) => job.status === 'convertendo');
  const queueStats = useMemo(() => getQueueStats(jobs), [jobs]);

  useEffect(() => {
    fetch('/api/jobs')
      .then((res) => res.json())
      .then((data) => {
        setJobs(data.jobs || []);
        setOverall(data.overall || 0);
      })
      .catch(() => setMessage('Não foi possível carregar a fila.'));

    fetch('/api/tools')
      .then((res) => res.json())
      .then(setTools)
      .catch(() => setTools(null));

    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => setOutputDir(data.outputDir || ''))
      .catch(() => setOutputDir(''));

    const events = new EventSource('/api/events');
    events.onmessage = (event) => {
      const data = JSON.parse(event.data);
      setJobs(data.jobs || []);
      setOverall(data.overall || 0);
    };
    events.onerror = () => setMessage('Conexão de status interrompida. Tentando reconectar...');
    return () => events.close();
  }, []);

  useEffect(() => {
    const hasJobs = jobs.length > 0;
    const hasConverting = jobs.some((job) => job.status === 'convertendo');
    const hasWaiting = jobs.some((job) => job.status === 'aguardando');
    const allConcluded = hasJobs && jobs.every((job) => job.status === 'concluido');

    if (!hasJobs) {
      queueWasRunningRef.current = false;
      completionSoundPlayedRef.current = false;
      return;
    }

    if (hasConverting) {
      queueWasRunningRef.current = true;
      completionSoundPlayedRef.current = false;
      return;
    }

    if (allConcluded && queueWasRunningRef.current && !completionSoundPlayedRef.current) {
      completionSoundPlayedRef.current = true;
      queueWasRunningRef.current = false;
      if (completionSoundEnabled) playCompletionSound(audioContextRef);
      return;
    }

    if (!hasWaiting && !allConcluded) {
      queueWasRunningRef.current = false;
      completionSoundPlayedRef.current = false;
    }
  }, [jobs, completionSoundEnabled]);

  function selectFiles(files) {
    if (!files.length) return;
    const items = files.filter(isVideoFile).map((file) => ({
      id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
      file
    }));
    if (!items.length) {
      setMessage('Nenhum vídeo compatível foi selecionado.');
      return;
    }
    setSelectedFiles((current) => [...current, ...items]);
    setMessage(`${formatCount(items.length, 'arquivo selecionado', 'arquivos selecionados')}.`);
    if (inputRef.current) inputRef.current.value = '';
  }

  function removeSelectedFile(id) {
    setSelectedFiles((current) => current.filter((item) => item.id !== id));
  }

  async function addSelectedToQueue() {
    if (!selectedFiles.length) return;
    setUploading(true);
    setMessage('');

    const formData = new FormData();
    for (const item of selectedFiles) {
      formData.append('videos', item.file);
      formData.append('lastModified', String(item.file.lastModified || ''));
    }
    formData.append('preset', preset);
    formData.append('suppressSilence', String(suppressSilence));
    formData.append('generateSrt', String(generateSrt));
    formData.append('generateTxt', String(generateTxt));
    formData.append('subtitleModel', subtitleModel);

    try {
      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha ao adicionar arquivos.');
      setSelectedFiles([]);
      setMessage(`${formatCount(data.jobs.length, 'arquivo adicionado', 'arquivos adicionados')} à fila.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setUploading(false);
    }
  }

  async function removeJob(id) {
    setMessage('');
    const res = await fetch(`/api/jobs/${id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setMessage(data.error || 'Não foi possível remover o arquivo.');
  }

  async function updateJobSettings(id, settings) {
    setMessage('');
    const res = await fetch(`/api/jobs/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setMessage(data.error || 'Não foi possível atualizar o vídeo.');
  }

  async function clearQueue() {
    setMessage('');
    const res = await fetch('/api/jobs', { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(data.error || 'Não foi possível limpar a fila.');
      return;
    }
    setMessage(`${formatCount(data.removed || 0, 'item removido', 'itens removidos')} da fila.`);
  }

  async function convertQueue() {
    setMessage('');
    unlockCompletionSound(audioContextRef);
    const res = await fetch('/api/convert', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setMessage(data.error || 'Não foi possível iniciar a conversão.');
  }

  async function openOutput() {
    const res = await fetch('/api/open-output', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setMessage(data.error || 'Não foi possível abrir a pasta de saída.');
  }

  async function revealOutput(id) {
    setMessage('');
    const res = await fetch(`/api/reveal/${id}`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setMessage(data.error || 'Não foi possível abrir a pasta do arquivo.');
  }

  async function selectOutput() {
    setMessage('');
    const res = await fetch('/api/select-output', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(data.error || 'Não foi possível escolher a pasta de saída.');
      return;
    }
    setOutputDir(data.outputDir || '');
    setMessage('Pasta de saída atualizada.');
  }

  return (
    <main className="app-shell">
      <section className="topbar">
        <div>
          <h1>Conversor de Vídeos Local</h1>
          <p>Fila sequencial com FFmpeg e corte opcional de silêncios via auto-editor.</p>
        </div>
        <div className="topbar-actions">
          <div className="topbar-buttons">
            <button className="secondary-button" type="button" onClick={selectOutput}>
              <FolderPlus size={18} />
              Escolher pasta de saída
            </button>
            <button className="secondary-button" type="button" onClick={openOutput}>
              <FolderOpen size={18} />
              Abrir pasta de saída
            </button>
          </div>
          {outputDir && <span className="output-path" title={outputDir}>{outputDir}</span>}
        </div>
      </section>

      <section className="workspace">
        <aside className="settings-panel">
          <label
            className={`dropzone ${dragging ? 'dragging' : ''}`}
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={(event) => {
              event.preventDefault();
              if (event.currentTarget.contains(event.relatedTarget)) return;
              setDragging(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              selectFiles(Array.from(event.dataTransfer.files || []));
            }}
          >
            <span className="upload-orb">
              <UploadCloud size={38} />
            </span>
            <span>Arraste seus vídeos aqui</span>
            <small>ou clique para selecionar MP4, MOV, MKV e outros formatos aceitos pelo FFmpeg</small>
            <input
              ref={inputRef}
              type="file"
              accept="video/*,.mov,.mkv,.avi,.webm"
              multiple
              onChange={(event) => selectFiles(Array.from(event.target.files || []))}
            />
          </label>

          <section className="selected-panel">
            <div>
              <h3>Arquivos selecionados</h3>
              <p>
                {selectedFiles.length
                  ? `${formatCount(selectedFiles.length, 'arquivo pronto', 'arquivos prontos')} para entrar na fila`
                  : 'Selecione arquivos antes de adicionar à fila'}
              </p>
            </div>
            <div className="selected-list">
              {selectedFiles.length === 0 ? (
                <div className="selected-empty">Nenhum arquivo selecionado.</div>
              ) : (
                selectedFiles.map((item) => (
                  <div className="selected-file" key={item.id}>
                    <span title={item.file.name}>{item.file.name}</span>
                    <small>{formatBytes(item.file.size)}</small>
                    <button type="button" onClick={() => removeSelectedFile(item.id)} title="Remover seleção">
                      <X size={16} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <div className="field-group compact-group">
            <label id="preset-label">Preset</label>
            <PresetPicker
              id="preset-label"
              open={presetOpen}
              value={preset}
              onOpenChange={setPresetOpen}
              onChange={setPreset}
            />
            <p>{presets.find((item) => item.id === preset)?.detail}</p>
          </div>

          <label className="checkbox-row compact-check">
            <input
              type="checkbox"
              checked={suppressSilence}
              onChange={(event) => setSuppressSilence(event.target.checked)}
            />
            <span>Suprimir silêncios</span>
          </label>

          <section className="option-section">
            <h3>Legenda</h3>
            <div className="inline-options">
              <label className="mini-checkbox">
                <input
                  type="checkbox"
                  checked={generateSrt}
                  onChange={(event) => setGenerateSrt(event.target.checked)}
                />
                <span>Gerar .srt</span>
              </label>

              <label className="mini-checkbox">
                <input
                  type="checkbox"
                  checked={generateTxt}
                  onChange={(event) => setGenerateTxt(event.target.checked)}
                />
                <span>Gerar .txt</span>
              </label>
            </div>

            {(generateSrt || generateTxt) && (
              <div className="field-group compact-group">
                <label id="subtitle-model-label">Modelo de legenda</label>
                <OptionPicker
                  id="subtitle-model-label"
                  open={subtitleModelOpen}
                  options={subtitleModels}
                  value={subtitleModel}
                  onOpenChange={setSubtitleModelOpen}
                  onChange={setSubtitleModel}
                />
              </div>
            )}
          </section>

          <label className="checkbox-row compact-check">
            <input
              type="checkbox"
              checked={completionSoundEnabled}
              onChange={(event) => setCompletionSoundEnabled(event.target.checked)}
            />
            <span>Som ao concluir fila</span>
          </label>

          <button
            className="primary-button"
            type="button"
            disabled={!selectedFiles.length || uploading}
            onClick={addSelectedToQueue}
          >
            {uploading ? <Loader2 className="spin" size={18} /> : <Plus size={18} />}
            Adicionar à fila
          </button>

          <ToolStatus tools={tools} suppressSilence={suppressSilence} generateSrt={generateSrt} />
          {message && <div className="notice">{message}</div>}
        </aside>

        <section className="queue-panel">
          <div className="queue-header">
            <div>
              <h2>Fila</h2>
              <p>{jobs.length ? formatCount(jobs.length, 'arquivo', 'arquivos') : 'Nenhum arquivo adicionado'}</p>
            </div>
            <div className="queue-tools">
              <button className="primary-button compact process-button" type="button" disabled={!waitingCount} onClick={convertQueue}>
                {converting ? <Loader2 className="spin" size={16} /> : <Play size={16} />}
                Processar fila
              </button>
              <button className="secondary-button compact" type="button" disabled={!jobs.length} onClick={clearQueue}>
                Limpar fila
              </button>
              <div className="overall">
                <span>Geral</span>
                <strong>{formatProgress(overall)}%</strong>
              </div>
            </div>
          </div>

          <div className="progress-track" aria-label="Progresso geral">
            <div style={{ width: `${formatProgress(overall)}%` }} />
          </div>

          {queueStats.count > 0 && (
            <div className="queue-summary">
              <MetricCard label="Original" value={formatBytes(queueStats.original)} />
              <MetricCard label="Final" value={formatBytes(queueStats.final)} />
              <MetricCard label={queueStats.delta <= 0 ? 'Redução' : 'Aumento'} value={formatSizeDelta(queueStats.delta, queueStats.original, true)} />
            </div>
          )}

          <div className="job-list">
            {jobs.length === 0 ? (
              <div className="empty-state">Adicione vídeos para montar a fila de conversão.</div>
            ) : (
              jobs.map((job) => (
                <JobRow key={job.id} job={job} onRemove={removeJob} onReveal={revealOutput} onUpdate={updateJobSettings} />
              ))
            )}
          </div>
        </section>
      </section>
    </main>
  );
}

function ToolStatus({ tools, suppressSilence, generateSrt }) {
  if (!tools) return null;

  const ffmpegOk = tools.ffmpeg && tools.ffprobe;
  const autoOk = tools.autoEditor;
  const whisperOk = tools.fasterWhisper;
  const warnings = [];
  if (!ffmpegOk) warnings.push('FFmpeg/FFprobe não encontrado. Instale com: brew install ffmpeg');
  if (suppressSilence && !autoOk) warnings.push('auto-editor não encontrado. Instale com: pipx install auto-editor');
  if (generateSrt && !whisperOk) warnings.push('faster-whisper será instalado automaticamente ao gerar a primeira legenda.');
  const detail = [
    `FFmpeg: ${ffmpegOk ? 'OK' : 'não instalado'}`,
    `Auto-Editor: ${autoOk ? 'OK' : 'não instalado'}`,
    `Faster-Whisper: ${whisperOk ? 'OK' : 'não instalado'}`
  ].join('\n');

  if (!warnings.length) {
    return (
      <div className="tool-pill ok" title={detail} tabIndex={0} aria-label={detail}>
        <span />
        Sistema pronto
      </div>
    );
  }

  return (
    <div className="tool-pill warning" title={`${detail}\n\n${warnings.join(' ')}`} tabIndex={0} aria-label={detail}>
      <span />
      Verificar ferramentas
    </div>
  );
}

function OptionPicker({ disabled = false, id, onChange, onOpenChange, open, options, value }) {
  const selected = options.find((item) => item.id === value) || options[0];

  return (
    <div className="custom-select">
      <button
        aria-expanded={open}
        aria-labelledby={id}
        className="select-trigger"
        disabled={disabled}
        type="button"
        onBlur={(event) => {
          if (!event.currentTarget.parentElement.contains(event.relatedTarget)) onOpenChange(false);
        }}
        onClick={() => !disabled && onOpenChange(!open)}
      >
        <span>{selected.label}</span>
        <ChevronDown className={open ? 'rotate' : ''} size={18} />
      </button>
      {open && !disabled && (
        <div className="select-menu" role="listbox">
          {options.map((item) => (
            <button
              className={item.id === value ? 'selected' : ''}
              key={item.id}
              role="option"
              type="button"
              aria-selected={item.id === value}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange(item.id);
                onOpenChange(false);
              }}
            >
              <span>{item.label}</span>
              {item.id === value && <Check size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PresetPicker(props) {
  return <OptionPicker {...props} options={presets} />;
}

function JobRow({ job, onRemove, onReveal, onUpdate }) {
  const [presetOpen, setPresetOpen] = useState(false);
  const [subtitleModelOpen, setSubtitleModelOpen] = useState(false);
  const canEdit = job.status === 'aguardando';
  const icon = {
    aguardando: <Clock3 size={18} />,
    convertendo: <Loader2 className="spin" size={18} />,
    concluido: <CheckCircle2 size={18} />,
    erro: <XCircle size={18} />,
    cancelado: <XCircle size={18} />
  }[job.status];

  return (
    <article className={`job-row ${job.status}`}>
      <div className="job-main">
        <div className="status-icon">{icon}</div>
        <div className="job-content">
          <div className="job-title">
            <strong title={job.originalName}>{job.originalName}</strong>
            <span className="status-badge">{statusLabels[job.status] || job.status}</span>
          </div>
          <div className="job-settings">
            <div className="job-setting-field">
              <span>Preset</span>
              <PresetPicker
                id={`preset-${job.id}`}
                disabled={!canEdit}
                open={presetOpen}
                value={job.preset}
                onOpenChange={setPresetOpen}
                onChange={(value) => onUpdate(job.id, { preset: value })}
              />
            </div>
            {(job.generateSrt || job.generateTxt) && (
              <div className="job-setting-field">
                <span>Legenda</span>
                <OptionPicker
                  id={`subtitle-model-${job.id}`}
                  disabled={!canEdit}
                  open={subtitleModelOpen}
                  options={subtitleModels}
                  value={job.subtitleModel}
                  onOpenChange={setSubtitleModelOpen}
                  onChange={(value) => onUpdate(job.id, { subtitleModel: value })}
                />
              </div>
            )}
          </div>
          <div className="job-options-row">
            <label className={`mini-checkbox ${!canEdit ? 'disabled' : ''}`}>
              <input
                type="checkbox"
                checked={Boolean(job.suppressSilence)}
                disabled={!canEdit}
                onChange={(event) => onUpdate(job.id, { suppressSilence: event.target.checked })}
              />
              <span>Suprimir silêncios</span>
            </label>
            <label className={`mini-checkbox ${!canEdit ? 'disabled' : ''}`}>
              <input
                type="checkbox"
                checked={Boolean(job.generateSrt)}
                disabled={!canEdit}
                onChange={(event) => onUpdate(job.id, { generateSrt: event.target.checked })}
              />
              <span>Gerar .srt</span>
            </label>
            <label className={`mini-checkbox ${!canEdit ? 'disabled' : ''}`}>
              <input
                type="checkbox"
                checked={Boolean(job.generateTxt)}
                disabled={!canEdit}
                onChange={(event) => onUpdate(job.id, { generateTxt: event.target.checked })}
              />
              <span>Gerar .txt</span>
            </label>
          </div>
          <div className={`progress-track ${job.progressIndeterminate ? 'indeterminate' : ''}`}>
            <div style={{ width: job.progressIndeterminate ? undefined : `${formatProgress(job.progress)}%` }} />
          </div>
          <div className="job-meta">
            {job.hasRealProgress && <span>{formatProgress(job.progress)}%</span>}
            {job.phase && <span>{job.phase}</span>}
            {job.etaSeconds !== null && <span>estimado: {formatEta(job.etaSeconds)}</span>}
            {job.subtitleFileName && <span>{job.subtitleFileName}</span>}
            {job.transcriptFileName && <span>{job.transcriptFileName}</span>}
          </div>
          {job.status === 'concluido' && job.outputSize !== null && (
            <div className="result-metrics">
              <MetricCard label="Original" value={formatBytes(job.originalSize)} />
              <MetricCard label="Final" value={formatBytes(job.outputSize)} />
              <MetricCard label={job.sizeDelta <= 0 ? 'Redução' : 'Aumento'} value={formatSizeDelta(job.sizeDelta, job.originalSize, true)} />
            </div>
          )}
          {job.error && <pre className="error-box">{job.error}</pre>}
        </div>
      </div>

      <div className="job-actions">
        {job.status === 'concluido' && (
          <button className="icon-button download" type="button" onClick={() => onReveal(job.id)}>
            <FolderOpen size={18} />
            Abrir pasta
          </button>
        )}
        <button className="icon-button" type="button" onClick={() => onRemove(job.id)} title="Remover ou cancelar">
          <X size={18} />
        </button>
      </div>
    </article>
  );
}

function MetricCard({ label, value }) {
  return (
    <div className="metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function formatEta(seconds) {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}m ${rest}s`;
}

function formatCount(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function formatProgress(value) {
  const progress = Number(value);
  if (!Number.isFinite(progress)) return 0;
  return Math.round(Math.max(0, Math.min(100, progress)));
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const digits = value >= 10 || unitIndex === 0 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unitIndex]}`;
}

function formatSizeDelta(delta, originalSize, compact = false) {
  if (!Number.isFinite(delta) || delta === 0) return 'sem diferença';
  const label = delta < 0 ? 'reduziu' : 'aumentou';
  const percent = Number.isFinite(originalSize) && originalSize > 0 ? Math.round(((originalSize - (originalSize + delta)) / originalSize) * 100) : null;
  const percentText = percent === null ? '' : ` (${percent > 0 ? '-' : '+'}${Math.abs(percent)}%)`;
  return compact ? `${formatBytes(Math.abs(delta))}${percentText}` : `${label} ${formatBytes(Math.abs(delta))}${percentText}`;
}

function isVideoFile(file) {
  if (file.type.startsWith('video/')) return true;
  return /\.(mov|mp4|mkv|avi|webm|m4v)$/i.test(file.name);
}

function getAudioContext(audioContextRef) {
  if (typeof window === 'undefined') return null;
  if (!audioContextRef.current) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    audioContextRef.current = new AudioContextClass();
  }
  return audioContextRef.current;
}

function unlockCompletionSound(audioContextRef) {
  const context = getAudioContext(audioContextRef);
  if (context?.state === 'suspended') context.resume().catch(() => {});
}

function playCompletionSound(audioContextRef) {
  const context = getAudioContext(audioContextRef);
  if (!context) return;
  if (context.state === 'suspended') context.resume().catch(() => {});

  const now = context.currentTime;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.075, now + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);
  gain.connect(context.destination);

  playTone(context, gain, 660, now, 0.22);
  playTone(context, gain, 880, now + 0.18, 0.28);
}

function playTone(context, gain, frequency, start, duration) {
  const oscillator = context.createOscillator();
  oscillator.type = 'sine';
  oscillator.frequency.setValueAtTime(frequency, start);
  oscillator.connect(gain);
  oscillator.start(start);
  oscillator.stop(start + duration);
}

function getQueueStats(jobs) {
  return jobs.reduce(
    (stats, job) => {
      if (job.status !== 'concluido' || !Number.isFinite(job.originalSize) || !Number.isFinite(job.outputSize)) {
        return stats;
      }

      stats.count += 1;
      stats.original += job.originalSize;
      stats.final += job.outputSize;
      stats.delta += job.outputSize - job.originalSize;
      return stats;
    },
    { count: 0, original: 0, final: 0, delta: 0 }
  );
}
