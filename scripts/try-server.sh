#!/usr/bin/env bash
# Sets MoonVane up on this computer from an unpacked package for a server, uses it as somebody who signs in would, and
# takes it away again. For a computer that is thrown away, such as CI's: it needs systemd and sudo without a password.
set -euo pipefail
package=$1

# Whether $1 is in what the rest of the words print. They may fail: what they say then is the point.
says() {
  local wanted=$1 out
  shift
  out=$("$@" 2>&1 || true)
  echo "\$ ${*: -3}"
  echo "$out"
  grep -qF -- "$wanted" <<< "$out" || { echo "::error::It doesn't say: $wanted"; sudo journalctl -u moonvane --no-pager | tail -20; exit 1; }
}
as_service() { sudo runuser -u moonvane -- env -C /var/lib/moonvane HOME=/var/lib/moonvane "$@"; }
command=(moonvane --remote-control)
# What $1 shows with no word, in a terminal that `script` makes. It would run on if q didn't end it.
full_screen() { (sleep 4; printf q) | timeout 20 script -qec "stty cols 100 rows 24; $1 --remote-control && echo It left" /dev/null; }

says "MoonVane doesn't run on this server" "$package/bin/moonvane" --remote-control check
says "Put MoonVane on this server?" full_screen "$package/bin/moonvane"
# Without the phones' port systemd would open none of the sockets, so nothing is set up then.
python3 -m http.server --bind 127.0.0.1 47831 > /dev/null 2>&1 &
taken=$!
sleep 1
says "Something uses 127.0.0.1:47831" "$package/bin/moonvane" --remote-control setup
[ ! -e /opt/moonvane ]
kill $taken
wait $taken || true
says "Runs, and starts with the server" "$package/bin/moonvane" --remote-control setup
says "Which AI provider should new sessions use by default?" full_screen moonvane
says "Claude        Not signed in" "${command[@]}" check
says "Sam <sam@example.com>" "${command[@]}" commits-as Sam sam@example.com
says "Made as sam@example.com" "${command[@]}" check

# What Claude runs in a session is the service's user.
says "Only the user who set MoonVane up here can do that" as_service "${command[@]}" resume
pid=$(systemctl show moonvane -p MainPID --value)
says "$(printf 'NoNewPrivs:\t1')" grep NoNewPrivs "/proc/$pid/status"
# Also on a system that lets programs of one user look into each other.
scope=/proc/sys/kernel/yama/ptrace_scope
if [ -e $scope ]; then before=$(cat $scope); echo 0 | sudo tee $scope > /dev/null; fi
says "Permission denied" as_service sh -c "echo x > /proc/$pid/mem"

as_service git init -q -b main repos/acme/api
as_service git -C repos/acme/api commit -q --allow-empty -m "One"
says "Session s1 starts on it" "${command[@]}" start api Say hi
says "Say hi" "${command[@]}" status

# The phones' port is systemd's, and the host answers there once a phone is let in.
says "No phone is paired" "${command[@]}" phones
says "isn't on this server" "${command[@]}" pair
# What Tailscale says when it is signed in, and keeps of where its address goes, which only root may change.
sudo tee /usr/local/bin/tailscale > /dev/null <<'END'
#!/bin/sh
case "$*" in
"status --json --peers=false") echo '{"BackendState":"Running","Self":{"DNSName":"north.example.ts.net."}}' ;;
"serve status --json") cat /run/moonvane-goes 2> /dev/null || echo null ;;
"serve --bg --yes --https=443 http://127.0.0.1:47831")
  echo '{"Web":{"north.example.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:47831"}}}}}' > /run/moonvane-goes ;;
"serve --yes --https=443 off") rm /run/moonvane-goes ;;
*) exit 1 ;;
esac
END
sudo chmod 755 /usr/local/bin/tailscale
says "It asks for a code" "${command[@]}" pair
says "MoonVane" curl -s --max-time 5 -H "Host: north.example.ts.net" http://127.0.0.1:47831/
says "Not MoonVane's address" curl -s --max-time 5 http://127.0.0.1:47831/

says "Say hi" full_screen moonvane
says "It left" full_screen moonvane

# A crash, and a start of the server: the session is there again.
sudo kill -9 "$pid"
for _ in $(seq 40); do sleep 0.5; moonvane --remote-control status > /dev/null 2>&1 && break; done
says "Say hi" "${command[@]}" status
sudo systemctl stop moonvane.service moonvane.socket
sudo systemctl start moonvane.socket moonvane.service
says "Say hi" "${command[@]}" status

# A program that a session could get into: the host doesn't run. Root sets it up again, for who it was set up for.
sudo chmod 755 /opt/moonvane/bin/node
sudo systemctl restart moonvane.service
sleep 2
says "A session could get into this process" "${command[@]}" logs
says "Runs, and starts with the server" sudo env -u SUDO_USER "${command[@]}" setup
says "Runs, and starts with the server" "${command[@]}" check
if [ -e $scope ]; then echo "$before" | sudo tee $scope > /dev/null; fi
says "Runs, and starts with the server" "$package/bin/moonvane" --remote-control setup

says "Nothing is removed yet" "${command[@]}" remove
sudo systemctl stop moonvane.service moonvane.socket
says "repos/acme/api: no remote to push to" "${command[@]}" remove
says "MoonVane is removed" "${command[@]}" remove --yes
[ ! -e /run/moonvane-goes ] && [ ! -e /opt/moonvane ] && [ ! -e /etc/systemd/system/moonvane.service ] && sudo test -d /var/lib/moonvane/repos/acme/api
echo "The server was set up, used and taken away."
