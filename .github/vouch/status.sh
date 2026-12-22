#!/usr/bin/env bash
# Usage: status.sh <login> <author_association> <user type> [list]
# Prints member, bot, vouched, denounced or unvouched.
set -euo pipefail
login=$1 association=$2 type=$3 list=${4:-.github/VOUCHED.td}
case "$association" in
  OWNER | MEMBER | COLLABORATOR) echo member; exit ;;
esac
if [ "$type" = Bot ]; then echo bot; exit; fi
status=$(awk -v who="${login,,}" '
  /^[[:space:]]*(#|$)/ { next }
  {
    handle = tolower($1); denounced = sub(/^-/, "", handle); sub(/^github:/, "", handle)
    if (handle == who) { print (denounced ? "denounced" : "vouched"); exit }
  }' "$list")
echo "${status:-unvouched}"
