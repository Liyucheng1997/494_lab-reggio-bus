#!/usr/bin/env bash
# 在服务器上运行，由 app-bus-pull.timer 每分钟触发一次：
# GitHub 的 main 分支有新提交时，在新目录里构建，健康检查通过才切换；失败自动退回上一版。
#
# 服务器目录：
#   /opt/apps/bus/repo        GitHub 仓库的检出，只用来取代码和这个脚本
#   /opt/apps/bus/.env        BUSONE_CONTACT（首次由 deploy.sh 上传，之后不覆盖）
#   /opt/apps/bus/cache       时刻表缓存 gtfs.zip，跨版本保留
#   /opt/apps/bus/releases/*  每次发布一个目录，保留最近两个
#   /opt/apps/bus/current     指向正在运行的版本
#   /opt/apps/bus/.deployed   正在运行的提交；.failed 是没能发布的提交，等下一次推送再试
set -euo pipefail
APP=/opt/apps/bus
DOMAIN=bus.liyucheng.me
PORT=4494

# 整个流程放进函数：脚本会在运行中被 git 更新，先读完再执行。
main() {
  exec 9>"$APP/.deploy.lock"
  flock -n 9 || exit 0
  cd "$APP/repo"
  git fetch -q origin main
  NEW=$(git rev-parse origin/main)
  [ "$NEW" = "$(cat "$APP/.deployed" 2>/dev/null || true)" ] && exit 0
  [ "$NEW" = "$(cat "$APP/.failed" 2>/dev/null || true)" ] && exit 0
  git reset -q --hard "$NEW"
  echo "发现新提交：$(git log -1 --format='%h %s')"
  # 先记为失败，发布成功才清除：中途出错或被打断都不会每分钟重来一遍
  echo "$NEW" > "$APP/.failed"

  REL=$APP/releases/$(date +%Y%m%d-%H%M%S)-${NEW:0:7}
  PREV=$(readlink -f "$APP/current" 2>/dev/null || true)
  DONE=
  trap '[ -n "$DONE" ] || rm -rf "$REL"' EXIT
  mkdir -p "$REL"
  git archive "$NEW" | tar x -C "$REL"
  ln -sfn "$APP/cache" "$REL/.cache"
  cd "$REL"
  # 依赖没变就直接硬链接上一版的 node_modules，省掉重新安装
  if [ -n "$PREV" ] && [ -d "$PREV/node_modules" ] && cmp -s "$PREV/package-lock.json" package-lock.json; then
    cp -al "$PREV/node_modules" node_modules
  else
    npm ci --no-audit --no-fund
  fi
  NODE_OPTIONS=--max-old-space-size=1024 nice -n 10 npm run build

  changed=
  for unit in app-bus.service app-bus-pull.service app-bus-pull.timer; do
    if ! cmp -s "deploy/$unit" "/etc/systemd/system/$unit"; then
      sudo cp "deploy/$unit" /etc/systemd/system/
      changed=1
    fi
  done
  if [ -n "$changed" ]; then
    sudo systemctl daemon-reload
    sudo systemctl enable app-bus
    sudo systemctl enable --now app-bus-pull.timer
  fi
  ln -sfn "$REL" "$APP/current"
  sudo systemctl restart app-bus

  ok=
  for _ in $(seq 1 40); do
    # 服务刚重启的头几秒连不上是正常的，不把这些重试写进日志
    if curl -fs -o /dev/null "http://127.0.0.1:$PORT/api/network"; then ok=1; break; fi
    sleep 1
  done
  if [ -z "$ok" ]; then
    echo '新版本没有通过健康检查'
    sudo journalctl -u app-bus -n 30 --no-pager || true
    if [ -n "$PREV" ] && [ -d "$PREV" ]; then
      ln -sfn "$PREV" "$APP/current"
      sudo systemctl restart app-bus
      echo "已退回 $PREV"
    fi
    exit 1
  fi

  if [ ! -f "/etc/nginx/sites-available/$DOMAIN" ]; then
    sudo cp deploy/nginx.conf "/etc/nginx/sites-available/$DOMAIN"
    sudo ln -sf "/etc/nginx/sites-available/$DOMAIN" "/etc/nginx/sites-enabled/$DOMAIN"
    sudo nginx -t && sudo systemctl reload nginx
    sudo certbot --nginx -d "$DOMAIN" --non-interactive --redirect
  fi

  DONE=1
  echo "$NEW" > "$APP/.deployed"
  rm -f "$APP/.failed"
  # 只保留最近两个版本
  ls -1dt "$APP"/releases/* | tail -n +3 | xargs -r rm -rf
  echo "已发布 ${NEW:0:7}：$REL"
}
main "$@"
exit
