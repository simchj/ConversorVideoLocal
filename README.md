# Conversor de Vídeos Local

Webapp local para macOS que coloca vídeos em uma fila e converte um por vez usando FFmpeg. Opcionalmente, usa `auto-editor` para suprimir silêncios antes de aplicar o preset final.

## Requisitos

- Node.js 18 ou superior
- FFmpeg instalado no sistema:

```bash
brew install ffmpeg
```

- Opcional, para usar "Suprimir silêncios":

```bash
pipx install auto-editor
```

Se você não usa `pipx`, instale-o com `brew install pipx`.

- Opcional, para gerar legendas `.srt` e transcrições `.txt`:

```bash
python3 -m pip install --user faster-whisper
```

O app também tenta instalar `faster-whisper` automaticamente na primeira geração de legenda, se ele ainda não estiver disponível.

## Como rodar

```bash
npm install
npm run dev
```

Depois abra:

```text
http://127.0.0.1:5173
```

O backend roda em `http://127.0.0.1:3001`.

## Pastas

- `uploads/`: arquivos enviados e temporários.
- `outputs/`: arquivos convertidos finais.
- `models/faster-whisper/`: modelos baixados automaticamente pelo faster-whisper.

As pastas são criadas automaticamente se não existirem. O app não apaga os arquivos originais do usuário.

## Legendas

Marque `Gerar legenda .srt` para criar uma legenda separada depois que o vídeo final for renderizado. Opcionalmente, marque `Gerar transcrição .txt` para salvar também a transcrição em texto.

Modelos disponíveis:

- Rápido: `base`
- Equilibrado: `small`
- Preciso: `medium`

Os arquivos são salvos na mesma pasta do vídeo final, com o mesmo nome base:

```text
video-final.mp4
video-final.srt
video-final.txt
```

O faster-whisper detecta o idioma automaticamente. Na primeira vez que um modelo for usado, ele pode ser baixado automaticamente para `models/faster-whisper/`. Depois disso, o uso tende a ser local/offline. Em macOS Apple Silicon, o app usa execução local em CPU com `int8`, que é uma configuração leve e compatível.

## Presets

- Alta qualidade: MP4, H.264, CRF 18, áudio AAC 320k.
- Equilibrado: MP4, H.264, CRF 23, áudio AAC 192k.
- Arquivo leve: MP4, H.264, CRF 28, áudio AAC 128k.
- Reels 4K vertical: MP4, H.264, 2160x3840, CRF 20, áudio AAC 256k.
- Reels 1080p vertical: MP4, H.264, 1080x1920, CRF 23, áudio AAC 192k.

Os presets verticais escalam e cortam o vídeo para preencher o formato correto. Nos demais presets, o FFmpeg mantém a orientação do arquivo, tratando metadados de rotação comuns em vídeos de iPhone.
