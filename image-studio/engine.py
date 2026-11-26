"""Local inference. One process per job releases all GPU memory when finished."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent
os.environ["HF_HOME"] = str(ROOT / "data" / "huggingface")
os.environ["U2NET_HOME"] = str(ROOT / "data" / "rembg")
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ["DO_NOT_TRACK"] = "1"
os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

import sys
import json

def progress(message):
    print(json.dumps({"progress": message}), flush=True)

def setup():
    from huggingface_hub import snapshot_download
    import torch
    for repo, name in [("stabilityai/sd-turbo", "generation"), ("timbrooks/instruct-pix2pix", "editing")]:
        progress(f"Downloading {name} model")
        snapshot_download(repo, allow_patterns=["model_index.json", "scheduler/*.json", "tokenizer/*", "feature_extractor/*.json", "*/config.json", "*/*.fp16.safetensors"], max_workers=2)
    progress("Downloading background removal model")
    from rembg import new_session
    new_session("u2net", providers=["CPUExecutionProvider"])
    ready = {"cuda": torch.cuda.is_available(), "gpu": torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU", "torch": torch.__version__}
    (ROOT / "data" / "ready.json").write_text(json.dumps(ready))
    progress("Setup complete")
    print(json.dumps(ready), flush=True)

def execute(job):
    # Inference never downloads or uploads anything. Setup is the only network step.
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    from PIL import Image, ImageOps
    output = Path(job["output"])
    if job["action"] == "remove":
        progress("Finding the subject and removing the background")
        from rembg import remove, new_session
        with Image.open(job["input"]) as source:
            source = ImageOps.exif_transpose(source).convert("RGBA")
            remove(source, session=new_session("u2net", providers=["CPUExecutionProvider"])).save(output)
        return
    import torch
    from diffusers import AutoPipelineForText2Image, StableDiffusionInstructPix2PixPipeline, EulerAncestralDiscreteScheduler
    if not torch.cuda.is_available():
        raise RuntimeError("CUDA is unavailable. Your NVIDIA driver may need updating; see README.md. Background removal and canvas tools still work.")
    dtype = torch.float16
    common = dict(torch_dtype=dtype, variant="fp16", use_safetensors=True, local_files_only=True, low_cpu_mem_usage=True)
    progress("Loading local model into memory")
    if job["action"] == "generate":
        pipe = AutoPipelineForText2Image.from_pretrained("stabilityai/sd-turbo", **common)
    else:
        pipe = StableDiffusionInstructPix2PixPipeline.from_pretrained("timbrooks/instruct-pix2pix", **common)
        pipe.scheduler = EulerAncestralDiscreteScheduler.from_config(pipe.scheduler.config)
    pipe.enable_attention_slicing()
    pipe.enable_vae_slicing()
    # Sequential offload keeps this usable with other GPU applications open.
    pipe.enable_sequential_cpu_offload()
    seed = int(job["seed"])
    generator = torch.Generator(device="cpu").manual_seed(seed)
    prompt = job["prompt"]
    with torch.inference_mode():
        if job["action"] == "generate":
            def callback(pipeline, step, timestep, kwargs):
                progress(f"Rendering step {step + 1} of 4")
                return kwargs
            result = pipe(prompt=prompt, num_inference_steps=4, guidance_scale=0.0,
                width=job["width"], height=job["height"], generator=generator, callback_on_step_end=callback)
        else:
            with Image.open(job["input"]) as source:
                rgba = ImageOps.exif_transpose(source).convert("RGBA")
                background = Image.new("RGBA", rgba.size, "white")
                background.alpha_composite(rgba)
                source = background.convert("RGB")
                source.thumbnail((512, 512), Image.Resampling.LANCZOS)
                width, height = [max(64, int(v // 8 * 8)) for v in source.size]
                source = source.resize((width, height), Image.Resampling.LANCZOS)
                def callback(pipeline, step, timestep, kwargs):
                    progress(f"Editing step {step + 1} of 20")
                    return kwargs
                result = pipe(prompt=prompt, image=source, num_inference_steps=20, guidance_scale=7.5,
                    image_guidance_scale=job.get("imageGuidance", 1.5), generator=generator, callback_on_step_end=callback)
    if getattr(result, "nsfw_content_detected", None) and any(result.nsfw_content_detected):
        raise RuntimeError("The model filtered this result. Try a different prompt.")
    result.images[0].save(output)

if __name__ == "__main__":
    try:
        if "--setup" in sys.argv:
            setup()
        else:
            execute(json.loads(sys.stdin.read()))
            print(json.dumps({"complete": True}), flush=True)
    except Exception as exc:
        import traceback
        traceback.print_exc(file=sys.stderr)
        print(json.dumps({"error": str(exc)}), flush=True)
        sys.exit(1)
