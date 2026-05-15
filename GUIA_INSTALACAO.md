# Conversor de Vídeos Local

Webapp local para converter vídeos em fila usando FFmpeg, com opções de compressão, corte de silêncios, geração de legendas `.srt` e transcrição `.txt`.

Desenvolvido por **Juliano Simch**  
Instagram: [@simchj](https://instagram.com/simchj)  
Email: <simchj@gmail.com>

O app roda no navegador, em `localhost`, mas todo o processamento acontece no computador do usuário. Ele não usa login, banco de dados, nuvem ou APIs pagas.

## O que o sistema faz

- Adiciona vários vídeos a uma fila.
- Converte um vídeo por vez para evitar sobrecarregar o computador.
- Aplica presets de qualidade/compressão.
- Exporta vídeos verticais para Reels em 4K ou 1080p.
- Opcionalmente corta silêncios com `auto-editor`.
- Opcionalmente gera legenda `.srt` com `faster-whisper`.
- Opcionalmente gera transcrição `.txt`.
- Mostra status, progresso e arquivos finais.
- Permite escolher a pasta de saída.
- Organiza cada fila processada em uma pasta própria dentro de `outputs/`.
- Mostra estatísticas de tamanho original, final e redução.
- Pode tocar um aviso sonoro discreto quando a fila inteira terminar.
- Mantém os arquivos originais intactos.

## Sistemas compatíveis

O projeto foi pensado para rodar localmente em:

- macOS
- Linux
- Windows

Observação: alguns recursos de abertura/seleção de pasta usam comandos do sistema operacional. O app foi desenvolvido inicialmente em macOS, mas as dependências principais, Node.js, FFmpeg, auto-editor e faster-whisper, são multiplataforma.

## Instalação no macOS

### 1. Instalar Homebrew

Se você ainda não tiver o Homebrew:

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

### 2. Instalar dependências principais

```bash
brew install node git ffmpeg python pipx
pipx ensurepath
```

Feche e abra o Terminal depois do `pipx ensurepath`.

Confira:

```bash
node -v
npm -v
git --version
ffmpeg -version
ffprobe -version
python3 --version
```

### 3. Instalar recursos opcionais

O `auto-editor` é necessário apenas para usar `Suprimir silêncios`.

```bash
pipx install auto-editor
auto-editor --version
```

O `faster-whisper` é necessário para gerar `.srt` e `.txt`. O app também tenta instalar automaticamente na primeira geração de legenda, se ele ainda não estiver disponível.

```bash
python3 -m pip install --user faster-whisper
python3 -c "import faster_whisper; print('ok')"
```

### 4. Baixar e rodar o projeto

```bash
git clone URL_DO_SEU_REPOSITORIO
cd NOME_DA_PASTA_DO_REPOSITORIO
npm install
npm run dev
```

Depois abra:

```text
http://127.0.0.1:5173
```

O backend roda em:

```text
http://127.0.0.1:3001
```

## Instalação no Linux

Os comandos abaixo usam Ubuntu/Debian como referência.

### 1. Instalar dependências principais

```bash
sudo apt update
sudo apt install -y git ffmpeg python3 python3-pip python3-venv
```

Instale Node.js e npm:

```bash
sudo apt install -y nodejs npm
```

Se quiser uma versão LTS mais recente do Node.js, use NodeSource:

```bash
curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
sudo apt install -y nodejs
```

Confira:

```bash
node -v
npm -v
git --version
ffmpeg -version
ffprobe -version
python3 --version
```

### 2. Instalar recursos opcionais

O `auto-editor` é necessário apenas para usar `Suprimir silêncios`.

```bash
python3 -m pip install --user pipx
python3 -m pipx ensurepath
pipx install auto-editor
auto-editor --version
```

Feche e abra o Terminal se o comando `auto-editor` ainda não for encontrado.

O `faster-whisper` é necessário para gerar `.srt` e `.txt`. O app também tenta instalar automaticamente na primeira geração de legenda, se ele ainda não estiver disponível.

```bash
python3 -m pip install --user faster-whisper
python3 -c "import faster_whisper; print('ok')"
```

### 3. Baixar e rodar o projeto

```bash
git clone URL_DO_SEU_REPOSITORIO
cd NOME_DA_PASTA_DO_REPOSITORIO
npm install
npm run dev
```

Depois abra:

```text
http://127.0.0.1:5173
```

O backend roda em:

```text
http://127.0.0.1:3001
```

## Instalação no Windows

Use o PowerShell para os comandos abaixo.

### 1. Instalar Node.js

Opção recomendada:

1. Acesse <https://nodejs.org>
2. Baixe a versão LTS.
3. Instale normalmente.
4. Feche e abra o PowerShell.

Confira:

```powershell
node -v
npm -v
```

### 2. Instalar Git

Baixe e instale:

<https://git-scm.com/download/win>

Confira:

```powershell
git --version
```

### 3. Instalar FFmpeg

Opção com Winget:

```powershell
winget install Gyan.FFmpeg
```

Ou baixe manualmente:

<https://www.gyan.dev/ffmpeg/builds/>

Feche e abra o PowerShell. Depois confirme que `ffmpeg` e `ffprobe` estão no PATH:

```powershell
ffmpeg -version
ffprobe -version
```

### 4. Instalar Python 3

Baixe em:

<https://www.python.org/downloads/>

Durante a instalação, marque:

```text
Add python.exe to PATH
```

Feche e abra o PowerShell. Confira:

```powershell
python --version
py --version
```

### 5. Instalar recursos opcionais

O `auto-editor` é necessário apenas para usar `Suprimir silêncios`.

```powershell
py -m pip install --user pipx
py -m pipx ensurepath
pipx install auto-editor
auto-editor --version
```

Feche e abra o PowerShell se o comando `auto-editor` ainda não for encontrado.

O `faster-whisper` é necessário para gerar `.srt` e `.txt`. O app também tenta instalar automaticamente na primeira geração de legenda, se ele ainda não estiver disponível.

```powershell
py -m pip install --user faster-whisper
py -c "import faster_whisper; print('ok')"
```

### 6. Baixar e rodar o projeto

```powershell
git clone URL_DO_SEU_REPOSITORIO
cd NOME_DA_PASTA_DO_REPOSITORIO
npm install
npm run dev
```

Depois abra:

```text
http://127.0.0.1:5173
```

O backend roda em:

```text
http://127.0.0.1:3001
```

## Como usar

1. Arraste ou selecione vídeos na área de upload.
2. Os arquivos aparecem em `Arquivos selecionados`.
3. Escolha o preset.
4. Marque `Suprimir silêncios`, se quiser.
5. Marque `Gerar .srt` e/ou `Gerar .txt`, se quiser legenda/transcrição.
6. Deixe `Som ao concluir fila` marcado se quiser receber um aviso sonoro quando todos os vídeos terminarem.
7. Clique em `Adicionar à fila`.
8. Na fila, ajuste configurações por vídeo enquanto ele estiver `aguardando`.
9. Clique em `Processar fila`.
10. Ao terminar, clique em `Abrir pasta` para acessar a pasta da fila processada.

## Presets disponíveis

- Alta qualidade: MP4, H.264, CRF 18, áudio AAC 320k.
- Equilibrado: MP4, H.264, CRF 23, áudio AAC 192k.
- Arquivo leve: MP4, H.264, CRF 28, áudio AAC 128k.
- Reels 4K vertical: MP4, H.264, 2160x3840, CRF 20, áudio AAC 256k.
- Reels 1080p vertical: MP4, H.264, 1080x1920, CRF 23, áudio AAC 192k.

## Legendas e modelos

Modelos disponíveis:

- Rápido: `base`
- Equilibrado: `small`
- Preciso: `medium`

Na primeira vez que um modelo for usado, ele pode ser baixado automaticamente. Os modelos ficam em:

```text
models/faster-whisper/
```

Os arquivos gerados ficam na mesma pasta do vídeo final:

```text
video-final.mp4
video-final.srt
video-final.txt
```

## Organização dos arquivos finais

A cada processamento de fila, o app cria uma pasta automática dentro da pasta de saída.

Exemplo:

```text
outputs/
  Fila-2026-05-15-14-32-08/
    IMG_0036.mp4
    IMG_0037.mp4
    IMG_0037.srt
    IMG_0037.txt
```

Todos os arquivos gerados naquela execução ficam juntos:

- vídeos convertidos;
- legendas `.srt`;
- transcrições `.txt`.

O nome do vídeo convertido mantém o nome base original:

```text
Entrada: IMG_0039.MOV
Saída:   IMG_0039.mp4
```

Se já existir um arquivo com o mesmo nome, o app cria uma variação segura:

```text
IMG_0039-1.mp4
IMG_0039-2.mp4
```

O app também tenta preservar a data de criação e modificação do arquivo original, quando o sistema operacional permite.

## Estatísticas de conversão

Ao concluir, cada item da fila mostra um resumo visual com:

- tamanho original;
- tamanho final;
- redução ou aumento;
- porcentagem de diferença.

A fila inteira também mostra um resumo total, somando todos os itens concluídos:

```text
Original 4.2 GB · Final 2.1 GB · Redução 2.1 GB (-50%)
```

## Aviso sonoro

A opção `Som ao concluir fila` toca um som curto e discreto no navegador quando todos os itens da fila terminarem com sucesso.

O som:

- vem ativado por padrão;
- toca apenas ao final da fila inteira;
- não toca ao concluir cada vídeo individual;
- não toca se a fila estiver vazia;
- não toca em cancelamentos ou erros.

## Pastas do projeto

- `uploads/`: arquivos enviados e temporários.
- `outputs/`: arquivos finais, se nenhuma outra pasta for escolhida.
- `models/faster-whisper/`: modelos baixados pelo faster-whisper.
- `backend/`: servidor Express e scripts locais.
- `frontend/`: interface React.

## Comandos úteis

Rodar o app:

```bash
npm run dev
```

Gerar build de produção:

```bash
npm run build
```

Checar sintaxe do backend:

```bash
node --check backend/index.js
```

Checar script Python:

```bash
PYTHONPYCACHEPREFIX=/tmp/conversor-pycache python3 -m py_compile backend/transcribe.py
```

No Windows:

```powershell
py -m py_compile backend/transcribe.py
```

## Solução de problemas

### FFmpeg não encontrado

macOS:

```bash
brew install ffmpeg
```

Linux:

```bash
sudo apt install -y ffmpeg
```

Windows:

```powershell
winget install Gyan.FFmpeg
```

### auto-editor não encontrado

macOS:

```bash
brew install pipx
pipx install auto-editor
```

Linux:

```bash
python3 -m pip install --user pipx
pipx install auto-editor
```

Windows:

```powershell
py -m pip install --user pipx
pipx install auto-editor
```

### faster-whisper não encontrado

macOS/Linux:

```bash
python3 -m pip install --user faster-whisper
```

Windows:

```powershell
py -m pip install --user faster-whisper
```

### Porta 5173 ocupada

O Vite pode abrir em outra porta, como `5174`. Veja a URL exibida no Terminal.

### Porta 3001 ocupada

macOS/Linux:

```bash
pkill -f "node backend/index.js"
pkill -f "node scripts/dev.mjs"
```

Windows PowerShell:

```powershell
Get-Process node | Stop-Process
```

Depois rode novamente:

```bash
npm run dev
```

### O primeiro uso de legenda demora

É normal. O modelo do faster-whisper pode estar sendo baixado pela primeira vez.

### Vídeo vertical saindo horizontal

As versões atuais limpam metadados de rotação no arquivo final. Se acontecer com um arquivo específico, teste novamente com a versão mais recente do projeto.

## Observações importantes

- O processamento acontece localmente no seu computador.
- Os arquivos originais não são apagados.
- A fila é processada em sequência, um vídeo por vez.
- Legendas não são queimadas no vídeo; são arquivos `.srt` separados.
- A transcrição `.txt` também é salva separadamente.
