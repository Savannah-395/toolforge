#!/bin/sh
set -eu
cd "$(dirname "$0")"
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin"
export PATH
if ! command -v node >/dev/null 2>&1 || ! node -e "process.exit(Number(process.versions.node.split('.')[0])>=22 ? 0 : 1)"; then
  echo '本演示需要 Node.js 22 或更高版本。'
  exit 1
fi
if [ ! -f dist/toolforge.cjs ]; then
  echo '请先按 README.zh-CN.md 说明构建源码。'
  exit 1
fi
printf '\nToolForge 库存查询演示\n本次使用模拟数据。演示会故意让旧命令缺少仓库编号，检查能否在升级前发现问题。\n\n'
node dist/toolforge.cjs demo
printf '\n演示通过。各入口的请求一致。新版接口要求提供仓库编号，旧示例中有一条需要更新。\n'
if [ -t 0 ]; then
  printf '按回车退出。'
  read -r finish
fi
