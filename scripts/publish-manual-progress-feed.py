"""Update the public progress feed without changing the deployed application release."""

from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import json
import os
import re
import subprocess


ROOT = Path(__file__).resolve().parents[1]
REPOSITORY = 'https://github.com/srt2777/AgriDx.git'
BRANCH = 'refs/heads/dev-preview-built'
STATUS = 'knowledge-progress.json'
INDEX_NAME = re.compile(r'assets/manual-page-ledger-([0-9a-f]{64})\.json')


def git(directory, *args, data=None):
    credential = ('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential') if os.environ.get('GH_TOKEN') else ()
    result = subprocess.run(['git', *credential, '-C', str(directory), *args], input=data,
                            env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'}, check=True,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return result.stdout


def update_feed(directory, files, progress):
    parent = git(directory, 'ls-remote', 'origin', BRANCH).split()[0].decode()
    git(directory, 'fetch', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', BRANCH)
    if git(directory, 'rev-parse', 'FETCH_HEAD').strip().decode() != parent:
        raise RuntimeError('发布分支已更新，请从新提交重试')
    git(directory, 'read-tree', parent)
    release = json.loads(git(directory, 'show', f'{parent}:dev-preview.json'))
    if release['repository'] != 'srt2777/AgriDx' or release['branch'] != 'main':
        raise ValueError('发布分支缺少有效的主线开发站构建')
    existing = git(directory, 'ls-tree', parent, '--', STATUS)
    if existing:
        prior = json.loads(git(directory, 'show', f'{parent}:{STATUS}'))
        if prior.get('observedAt', '') > progress['observedAt']:
            raise ValueError('发布分支已包含更新的台账进度')
        if all(prior.get(key) == value for key, value in progress.items() if key != 'observedAt'):
            print(f'进度内容无变化，保留产物提交 {parent}')
            return
    updates = []
    for path, source in files:
        blob = git(directory, 'hash-object', '-w', '--no-filters', '--', str(source)).strip()
        updates.append(b'100644 ' + blob + b'\t' + path.encode() + b'\0')
    git(directory, 'update-index', '-z', '--index-info', data=b''.join(updates))
    tree = git(directory, 'write-tree', '--missing-ok').strip().decode()
    name = git(ROOT, 'config', 'user.name').strip().decode()
    email = git(ROOT, 'config', 'user.email').strip().decode()
    commit = git(directory, '-c', f'user.name={name}', '-c', f'user.email={email}',
                 'commit-tree', tree, '-p', parent, '-m', f'Manual progress {progress["observedAt"]}').strip().decode()
    git(directory, 'push', 'origin', f'{commit}:{BRANCH}')
    if git(directory, 'ls-remote', 'origin', BRANCH).split()[0].decode() != commit:
        raise RuntimeError('推送后发布分支已再次更新，请复验产物')
    print(json.dumps({'artifact': commit, 'application': release['commit'], 'progress': progress['observedAt']}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('feed_directory', type=Path)
    args = parser.parse_args()
    feed = args.feed_directory.resolve()
    manifest = feed / STATUS
    progress = json.loads(manifest.read_text(encoding='utf-8'))
    match = INDEX_NAME.fullmatch(progress['indexAsset'])
    if progress['schema'] != 1 or not match:
        raise ValueError('逐页台账产物路径或结构无效')
    index = feed / match[0]
    if index.is_symlink() or index.stat().st_size > 8 * 1024 ** 2 or sha256(index.read_bytes()).hexdigest() != match[1]:
        raise ValueError('逐页台账产物哈希或大小无效')
    with TemporaryDirectory(prefix='agridx-manual-feed-') as temporary:
        git(Path(temporary), 'init', '--quiet')
        git(Path(temporary), 'remote', 'add', 'origin', REPOSITORY)
        update_feed(Path(temporary), [(STATUS, manifest), (match[0], index)], progress)


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as error:
        raise SystemExit(error.stderr.decode(errors='replace').strip()) from error
