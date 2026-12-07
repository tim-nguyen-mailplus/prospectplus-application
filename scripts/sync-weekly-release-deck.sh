#!/bin/bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

cd "/Users/ankithravindran/Development/Antigravity/prospectplus-application"

npx tsx scripts/generate-weekly-release-deck.ts
npx tsx scripts/send-weekly-release-deck.ts --sync-only
