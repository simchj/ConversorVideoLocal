import argparse
import os
import sys
from pathlib import Path


def timestamp(seconds):
    milliseconds = int(round(seconds * 1000))
    hours = milliseconds // 3_600_000
    milliseconds %= 3_600_000
    minutes = milliseconds // 60_000
    milliseconds %= 60_000
    secs = milliseconds // 1000
    millis = milliseconds % 1000
    return f"{hours:02}:{minutes:02}:{secs:02},{millis:03}"


def write_srt(segments, output_path):
    with open(output_path, "w", encoding="utf-8") as file:
        for index, segment in enumerate(segments, start=1):
            text = segment.text.strip()
            if not text:
                continue
            file.write(f"{index}\n")
            file.write(f"{timestamp(segment.start)} --> {timestamp(segment.end)}\n")
            file.write(f"{text}\n\n")


def write_txt(segments, output_path):
    text = " ".join(segment.text.strip() for segment in segments if segment.text.strip())
    with open(output_path, "w", encoding="utf-8") as file:
        file.write(text.strip() + ("\n" if text.strip() else ""))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--audio", required=True)
    parser.add_argument("--srt", required=True)
    parser.add_argument("--txt")
    parser.add_argument("--model", default="small")
    parser.add_argument("--duration", type=float, default=0)
    parser.add_argument("--models-dir", required=True)
    args = parser.parse_args()

    try:
        from faster_whisper import WhisperModel
    except ImportError:
        print("ERROR faster-whisper nao esta instalado", file=sys.stderr, flush=True)
        return 2

    os.makedirs(args.models_dir, exist_ok=True)
    model = WhisperModel(
        args.model,
        device="cpu",
        compute_type="int8",
        download_root=args.models_dir,
        local_files_only=False,
    )

    print("PHASE detectando idioma", flush=True)
    segments_iter, info = model.transcribe(
        args.audio,
        beam_size=5,
        language=None,
        vad_filter=True,
    )
    print(f"LANGUAGE {info.language}", flush=True)
    print("PHASE gerando legenda", flush=True)

    segments = []
    last_progress = -1
    duration = max(args.duration or 0, getattr(info, "duration", 0) or 0)

    for segment in segments_iter:
        segments.append(segment)
        if duration > 0:
            progress = max(0, min(100, round((segment.end / duration) * 100)))
            if progress != last_progress:
                last_progress = progress
                print(f"PROGRESS {progress}", flush=True)

    write_srt(segments, args.srt)
    if args.txt:
        write_txt(segments, args.txt)

    print("PROGRESS 100", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
