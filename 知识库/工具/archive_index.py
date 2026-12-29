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


def archive_hierarchy_files(index):
    """原有组件词表和关联在主文件，后续只追加关联分片。"""
    index = Path(index)
    files = [index / 'hierarchy.json']
    try:
        parts = sorted((index / 'hierarchy.d').iterdir())
    except FileNotFoundError:
        parts = []
    for i, file in enumerate(parts, 1):
        if file.is_symlink() or not file.is_file() or file.name != f'part-{i:06d}.json' or i > 999999:
            raise ValueError(f'无效的分层导航分片 {file.name}')
        files.append(file)
    return files


def archive_hierarchy_sections(index):
    # Readers interested only in a small subset of links can release each
    # shard after checking every row. Materialized callers use the same parser.
    first, *parts = archive_hierarchy_files(index)
    yield json.loads(first.read_text(encoding='utf8'))
    for file in parts:
        part = json.loads(file.read_text(encoding='utf8'))
        if (not isinstance(part, dict) or set(part) != {'schema_version', 'updated_at', 'entries'}
                or type(part['schema_version']) is not int or part['schema_version'] != 1
                or not isinstance(part['updated_at'], str)
                or not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', part['updated_at'])
                or not isinstance(part['entries'], list) or not part['entries']
                or any(not isinstance(row, dict) or not isinstance(row.get('entry_id'), str)
                       or not row['entry_id'] or not isinstance(row.get('components'), list)
                       for row in part['entries'])):
            raise ValueError(f'分层导航分片内容异常 {file.name}')
        yield part


def archive_hierarchy(index):
    sections = archive_hierarchy_sections(index)
    data = next(sections)
    for part in sections:
        data['entries'].extend(part['entries'])
        data['updated_at'] = max(data['updated_at'], part['updated_at'])
    return data


def plan_hierarchy_append(index, links, updated_at=None):
    """仅规划增量写入。对未启用导航分片的旧工作树保留原格式。"""
    files = archive_hierarchy_files(index)
    if not links:
        return {}
    if len(files) == 1:
        target = files[0]
        value = json.loads(target.read_text(encoding='utf8'))
        value['entries'].extend(links)
        if updated_at:
            value['updated_at'] = max(value.get('updated_at', ''), updated_at)
    else:
        from datetime import datetime, timedelta, timezone
        if len(files) > 999999:
            raise ValueError('分层导航分片编号耗尽')
        target = Path(index) / 'hierarchy.d' / f'part-{len(files):06d}.json'
        today = datetime.now(timezone(timedelta(hours=8))).date().isoformat()
        value = {'schema_version': 1, 'updated_at': updated_at or today, 'entries': links}
    return {target: (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf8')}


def append_hierarchy_links(index, links, updated_at=None):
    for path, content in plan_hierarchy_append(index, links, updated_at).items():
        with path.open('wb' if path.name == 'hierarchy.json' else 'xb') as stream:
            stream.write(content)
