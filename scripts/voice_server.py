"""Local personal voice engine. Run with Python 3.11 and chatterbox-tts installed."""
import base64
import io
import json
import os
import tempfile
import wave
from http.server import BaseHTTPRequestHandler, HTTPServer

import torch
import soundfile
from chatterbox.mtl_tts import ChatterboxMultilingualTTS


class VoiceHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        if (self.path != "/speak" or self.headers.get("Host") != "127.0.0.1:3212"
                or self.headers.get("Origin") or self.headers.get("Content-Type") != "application/json"):
            self.send_error(403)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 1_600_000:
                raise ValueError()
            data = json.loads(self.rfile.read(size))
            sample = base64.b64decode(data["sample"], validate=True)
            with wave.open(io.BytesIO(sample)) as source:
                if (source.getnchannels(), source.getsampwidth(), source.getframerate()) != (1, 2, 16000):
                    raise ValueError()
                if not 48000 <= source.getnframes() <= 480000:
                    raise ValueError()
            if data["language"] not in ("hi", "en") or not 0 < len(data["text"]) <= 1600:
                raise ValueError()
        except (KeyError, TypeError, ValueError, EOFError, wave.Error):
            self.send_error(400)
            return
        try:
            with tempfile.TemporaryDirectory() as directory:
                path = os.path.join(directory, "reference.wav")
                with open(path, "wb") as file:
                    file.write(sample)
                try:
                    audio = model.generate(data["text"], language_id=data["language"], audio_prompt_path=path)
                finally:
                    model.conds = None
                output = io.BytesIO()
                soundfile.write(output, audio.detach().cpu().numpy().reshape(-1), model.sr, format="WAV")
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.end_headers()
            self.wfile.write(output.getvalue())
        except Exception:
            self.send_error(500)


if __name__ == "__main__":
    device = "cuda" if torch.cuda.is_available() else "cpu"
    weights = os.getenv("KN_VOICE_MODEL_DIR")
    model = (ChatterboxMultilingualTTS.from_local(weights, device) if weights
             else ChatterboxMultilingualTTS.from_pretrained(device=device))
    print("Personal voice engine ready on port 3212", flush=True)
    HTTPServer(("127.0.0.1", 3212), VoiceHandler).serve_forever()
