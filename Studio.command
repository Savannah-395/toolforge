#!/bin/sh
set -eu
cd "$(dirname "$0")"
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
export PATH
if ! command -v node >/dev/null 2>&1 || ! node -e "process.exit(Number(process.versions.node.split('.')[0])>=22 ? 0 : 1)"; then
  echo '本机调试需要 Node.js 22 或更高版本。你也可以直接打开 dist/studio.html。'
  exit 1
fi
if [ ! -f dist/toolforge.cjs ]; then
  echo '请先按 README.zh-CN.md 说明构建源码。'
  exit 1
fi
printf '\n请在浏览器中打开下方地址，点击「请求调试」。按 Control+C 停止本机服务。\n'
exec node dist/toolforge.cjs studio "$@"
