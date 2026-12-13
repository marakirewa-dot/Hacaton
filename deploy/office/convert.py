"""One conversion per socket connection in a private, disposable filesystem."""
from pathlib import Path
import subprocess
import sys
import zipfile


def convert():
    ext, size = sys.stdin.buffer.readline(40).decode("ascii").strip().split(" ")
    if ext not in {"doc", "docx", "odt", "rtf", "ppt", "pptx", "odp"}:
        raise ValueError()
    size = int(size)
    if not 0 < size <= 6 * 1024**2:
        raise ValueError()
    data = sys.stdin.buffer.read(size)
    if len(data) != size:
        raise ValueError()
    source = Path("/tmp/document." + ext)
    source.write_bytes(data)
    if ext in {"docx", "pptx", "odt", "odp"}:
        with zipfile.ZipFile(source) as archive:
            parts = archive.infolist()
            main = {"docx": "word/document.xml", "pptx": "ppt/presentation.xml"}.get(ext, "content.xml")
            if len(parts) > 16000 or sum(item.file_size for item in parts) > 160 * 1024**2:
                raise ValueError()
            archive.getinfo(main)
    profile = Path("/tmp/profile/user")
    profile.mkdir(parents=True)
    (profile / "registrymodifications.xcu").write_text(
        '<oor:items xmlns:oor="http://openoffice.org/2001/registry">'
        '<item oor:path="/org.openoffice.Office.Common/Security/Scripting">'
        '<prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop>'
        '<prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>'
        '</item></oor:items>'
    )
    command = ["/usr/lib/libreoffice/program/soffice.bin", "-env:UserInstallation=file:///tmp/profile",
               "--headless", "--norestore", "--nodefault", "--nofirststartwizard",
               "--convert-to", "pdf", "--outdir", "/tmp", str(source)]
    # LibreOffice requests a single restart (81) after creating a fresh profile.
    for attempt in range(2):
        run = subprocess.run(command, timeout=27, stdin=subprocess.DEVNULL,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             env={"PATH": "/usr/bin:/bin", "HOME": "/tmp", "LANG": "C.UTF-8",
                                  "SAL_USE_VCLPLUGIN": "svp", "MAX_CONCURRENCY": "2"})
        if attempt or run.returncode != 81:
            run.check_returncode()
            break
    target = Path("/tmp/document.pdf")
    if not target.is_file() or target.stat().st_size > 32 * 1024**2:
        raise ValueError()
    result = target.read_bytes()
    if not result.startswith(b"%PDF-"):
        raise ValueError()
    sys.stdout.buffer.write(b"PDF " + str(len(result)).encode("ascii") + b"\n" + result)


if __name__ == "__main__":
    try:
        convert()
    except Exception as error:
        print(type(error).__name__, file=sys.stderr)
        sys.stdout.buffer.write(b"ERROR\n")
