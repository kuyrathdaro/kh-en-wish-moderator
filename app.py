"""The API as a Hugging Face Gradio Space on free ZeroGPU hardware. See docs/hosting.md.

Apps and the website use the API routes, which run on the CPU: GPU time is limited to a few
minutes a day per caller, and one short message does not need it. The Space's own page
checks many lines at once, on the GPU.
"""

import spaces  # isort: skip  # must come before torch

import gradio as gr
import httpx
import torch
import uvicorn

from api import main
from model_service.app import app as model_app
from model_service.app import load_model

model = load_model()
model_app.state.model = model
# Same model service as elsewhere, called inside this process instead of over the network.
main.model_transport = httpx.ASGITransport(app=model_app)


@spaces.GPU(duration=30)
def score_all(lines: list[str]) -> list[float]:
    # On ZeroGPU this runs in a separate process, so the API's copy stays on the CPU.
    if torch.cuda.is_available() and hasattr(model, "model"):
        model.model.to("cuda")
    return [model.score(line) for line in lines]


def check_lines(text: str) -> list[list]:
    lines = [line.strip()[:2000] for line in text.splitlines() if line.strip()][:50]
    if not lines:
        return []
    rows = []
    for line, score in zip(lines, score_all(lines)):
        rows.append([line, "Rude" if score >= main.THRESHOLD else "Fine", round(score, 3)])
    return rows


page = gr.Interface(
    check_lines,
    gr.Textbox(label="Sentences, one per line (up to 50)", lines=6),
    gr.Dataframe(headers=["Sentence", "Result", "Score"], label="Results"),
    title="Khmer/English Wish Moderator",
    description="Checks Khmer, Romanized Khmer, and English wishes (one per line) using the fine-tuned AI model.",
    flagging_mode="never",
    api_name=False,
    concurrency_limit=1,
)
# History off: sentences people check are not kept.
# SSR off: Hugging Face sets GRADIO_SSR_MODE=True, which makes mount_gradio_app start
# a Node proxy on port 7860 before uvicorn and ZeroGPU startup run.
app = gr.mount_gradio_app(main.app, page, path="/", run_history=False, ssr_mode=False)

if __name__ == "__main__":
    # ZeroGPU stops a Space that does not report its GPU function at start. Versions of
    # spaces before 0.52 report only from Gradio's launch(), which is not used here.
    if spaces.config.Config.zero_gpu and not hasattr(spaces.zero, "ZeroGPUMiddleware"):
        spaces.zero.startup()
    uvicorn.run(app, host="0.0.0.0", port=7860, access_log=False)
