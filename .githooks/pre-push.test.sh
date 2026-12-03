#!/bin/sh
# Checks .githooks/pre-push against a throwaway repo and a temporary denylist of made-up terms.
# Run: sh .githooks/pre-push.test.sh
set -eu
hook=$(cd "$(dirname "$0")" && pwd)/pre-push
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export HOME="$tmp/home" GIT_CONFIG_NOSYSTEM=1
mkdir -p "$HOME/books-private"
git init -q --bare "$tmp/remote.git"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.email t@example.com
git config user.name t
git config core.hooksPath "$(dirname "$hook")"
git remote add origin "$tmp/remote.git"
fails=0
check() { # name, expected exit (0 pushed / 1 blocked), branch (default main)
  if git push -q origin "HEAD:${3:-main}" >"$tmp/out" 2>&1; then got=0; else got=1; fi
  if [ "$got" = "$2" ]; then echo "ok   $1"; else echo "FAIL $1"; cat "$tmp/out"; fails=1; fi
}

echo "clean" >a.txt && git add a.txt && git commit -qm "first"
check "no denylist file: push goes through" 0

printf '# comment\n\nZorblax Quill\n' >"$HOME/books-private/denylist.txt"
echo "line" >>a.txt && git commit -qam "second"
check "clean commit: push goes through" 0

printf 'one\nthe zorblax quill appears\n' >b.txt && git add b.txt && git commit -qm "third"
check "term in an added line (any case): blocked" 1
grep -q '^b.txt:2: ' "$tmp/out" || { echo "FAIL names the file and line"; cat "$tmp/out"; fails=1; }

git reset -q --hard HEAD~1
git commit -q --allow-empty -m "add ZORBLAX QUILL"
check "term in a commit message: blocked" 1

git reset -q --hard HEAD~1
mkdir -p zorblax-quill && echo x >zorblax-quill/x.txt && git add . && git commit -qm "dir"
printf 'zorblax-quill\n' >>"$HOME/books-private/denylist.txt"
check "term in a file path: blocked" 1

git reset -q --hard HEAD~1
echo "more" >>a.txt && git commit -qam "fourth"
start=$(date +%s)
check "clean commit on a new branch: goes through" 0 feature
[ $(($(date +%s) - start)) -le 1 ] || { echo "FAIL took over a second"; fails=1; }

exit $fails
