#!/usr/bin/env bash
# 平时不用运行：推送到 GitHub 的 main 分支后，服务器一分钟内会自己发布（见 deploy/pull.sh）。
# 这个脚本用于首次安装，或想立刻发布、重试一次失败的发布：bash deploy/deploy.sh [ssh 主机名]
# 它发布的是 GitHub 上的 main，不是本机没推送的改动。
set -euo pipefail
HOST="${1:-reader-server}"
APP=/opt/apps/bus
REPO=https://github.com/Liyucheng1997/494_lab-reggio-bus.git
cd "$(dirname "$0")/.."

ssh "$HOST" "sudo mkdir -p $APP && sudo chown \$(id -un): $APP && mkdir -p $APP/releases $APP/cache"
if ! ssh "$HOST" "test -s $APP/.env"; then
  [ -f .env.local ] || { echo "本机缺少 .env.local（BUSONE_CONTACT），见 README"; exit 1; }
  tr -d '\r' < .env.local | ssh "$HOST" "umask 077 && cat > $APP/.env"
  echo "已上传 .env"
fi

ssh "$HOST" "
  set -euo pipefail
  [ -d $APP/repo/.git ] || git clone -q $REPO $APP/repo
  cd $APP/repo
  git fetch -q origin main
  git reset -q --hard origin/main
  for unit in app-bus-pull.service app-bus-pull.timer; do
    cmp -s deploy/\$unit /etc/systemd/system/\$unit || sudo cp deploy/\$unit /etc/systemd/system/
  done
  sudo systemctl daemon-reload
  sudo systemctl enable -q --now app-bus-pull.timer
  rm -f $APP/.failed
  # 和定时器走同一条路；已经在发布时会等它结束
  sudo systemctl start app-bus-pull.service || true
  sudo journalctl -u app-bus-pull.service -n 15 --no-pager -o cat
  if [ \"\$(cat $APP/.deployed 2>/dev/null)\" != \"\$(git rev-parse origin/main)\" ]; then
    echo '发布没有成功，线上仍是上一版'
    exit 1
  fi
  systemctl is-active app-bus
"
echo
echo "已发布：https://bus.liyucheng.me"
