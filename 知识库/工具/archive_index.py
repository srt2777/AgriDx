"""Shared file layout for the formal tractor archive index."""
import json
from pathlib import Path
import re

ENTRY_INDEX = 'entries.jsonl'
ENTRY_PARTS = 'entries.d'
PART_NAME = re.compile(r'part-[0-9]{6}\.jsonl')
PART_LIMIT = 32 * 1024 * 1024


def archive_entry_files(index):
    index = Path(index)
    parts = index / ENTRY_PARTS
    try:
        candidates = sorted(parts.iterdir())
    except FileNotFoundError:
        candidates = []
    paths = [index / ENTRY_INDEX]
    for file in candidates:
        if file.suffix != '.jsonl':
            continue
        if file.is_symlink() or not file.is_file() or not PART_NAME.fullmatch(file.name):
            raise ValueError(f'无效的知识索引分片：{file.name}')
        paths.append(file)
    return paths


def archive_entry_rows(index):
    for file in archive_entry_files(index):
        with file.open(encoding='utf8') as stream:
            for line in stream:
                if line.strip():
                    yield json.loads(line)


def plan_archive_append(index, entries, part_limit=PART_LIMIT):
    """Return only the files changed by an append, preserving existing row order."""
    files = archive_entry_files(index)
    current = files[-1]
    part = int(current.stem.split('-')[-1]) if len(files) > 1 else 0
    size = current.stat().st_size
    contents = bytearray(current.read_bytes()) if size < part_limit else bytearray()
    output = {}
    for entry in entries:
        line = (json.dumps(entry, ensure_ascii=False) + '\n').encode()
        if len(line) > part_limit:
            raise ValueError('单条知识索引记录超过分片上限')
        separator = size and not contents.endswith(b'\n')
        if size + bool(separator) + len(line) > part_limit:
            part += 1
            if part > 999999:
                raise ValueError('知识索引分片编号耗尽')
            current = Path(index) / ENTRY_PARTS / f'part-{part:06d}.jsonl'
            contents, size, separator = bytearray(), 0, False
        if separator:
            contents.extend(b'\n')
        contents.extend(line)
        size = len(contents)
        output[current] = contents
    return output


def append_archive_entries(index, entries):
    for path, content in plan_archive_append(index, entries).items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
