"""Install the optional, pinned browser-side speech assets. No user audio is needed."""
import hashlib
import io
import json
from pathlib import Path
import tarfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor

base = Path(__file__).resolve().parents[1]
manifest = json.loads((base / 'lib/speech-manifest.json').read_text('utf8'))
target = base / 'speech-assets'
target.mkdir(exist_ok=True)
urls = {
    'whisper-LICENSE.txt': 'https://raw.githubusercontent.com/openai/whisper/main/LICENSE',
    'ort-LICENSE.txt': 'https://raw.githubusercontent.com/microsoft/onnxruntime/v1.22.0/LICENSE',
}
def checked(data, digest):
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError('Asset SHA-256 mismatch')
    return data

def fetch(url, digest):
    with urllib.request.urlopen(url,timeout=90) as response:
        return checked(response.read(40000000),digest)

def install(item):
    key, digest = item
    path = (target / key).resolve()
    if not path.is_relative_to(target.resolve()):
        raise ValueError('Asset outside speech directory')
    if path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest()==digest:
        return
    if key.startswith('whisper-tiny/'):
        url='https://huggingface.co/onnx-community/whisper-tiny/resolve/'+manifest['revision']+'/'+key.split('/',1)[1]
        data=fetch(url,digest)
    elif key in urls:
        data=fetch(urls[key],digest)
    else:
        return key
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_bytes(data)

with ThreadPoolExecutor(max_workers=4) as pool:
    dist=[key for key in pool.map(install,manifest['files'].items()) if key]
if dist:
    url='https://registry.npmjs.org/@huggingface/transformers/-/transformers-'+manifest['version']+'.tgz'
    package=fetch(url,manifest['_sha256'])
    with tarfile.open(fileobj=io.BytesIO(package),mode='r:gz') as archive:
        for name in dist:
            item='package/LICENSE' if name=='transformers-LICENSE.txt' else 'package/dist/'+name
            (target/name).write_bytes(checked(archive.extractfile(item).read(),manifest['files'][name]))
print('Browser speech assets verified:',len(manifest['files']))
