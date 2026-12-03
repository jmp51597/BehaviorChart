#!/bin/bash
# Double-click to test the security rules (firestore.rules).
# Runs against a fake test database on this Mac, never the live app.
# The first run downloads Java and the test database (about 250 MB), so give it a few minutes.

cd "$(dirname "$0")" || exit 1
clear
echo "Behavior Chart: testing the security rules"
echo

# Find Node (installed with nvm or Homebrew)
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
export PATH="$HOME/.homebrew/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js isn't installed. Get the LTS version from https://nodejs.org, then double-click this file again."
  read -n 1 -s -r -p "Press any key to close."
  exit 1
fi

# Find Java 21+, or download a private copy into .tools/ (no install, no password)
if JAVA_HOME_FOUND=$(/usr/libexec/java_home -v 21+ 2>/dev/null); then
  export JAVA_HOME="$JAVA_HOME_FOUND"
else
  JDK_DIR="$PWD/.tools/jdk"
  if [ ! -x "$JDK_DIR/Contents/Home/bin/java" ]; then
    echo "Step 1 of 3: downloading Java (one time only, about 190 MB)..."
    ARCH=$(uname -m); [ "$ARCH" = "arm64" ] && ARCH=aarch64
    mkdir -p .tools && rm -rf "$JDK_DIR" .tools/jdk.tar.gz
    curl -fL --progress-bar -o .tools/jdk.tar.gz \
      "https://api.adoptium.net/v3/binary/latest/21/ga/mac/$ARCH/jdk/hotspot/normal/eclipse" || { echo "Java download failed. Check your internet connection and try again."; read -n 1 -s -r -p "Press any key to close."; exit 1; }
    mkdir -p "$JDK_DIR" && tar -xzf .tools/jdk.tar.gz -C "$JDK_DIR" --strip-components=1 && rm .tools/jdk.tar.gz
  fi
  export JAVA_HOME="$JDK_DIR/Contents/Home"
fi
export PATH="$JAVA_HOME/bin:$PATH"

echo
echo "Step 2 of 3: getting the test tools ready..."
npm install --no-audit --no-fund --loglevel=error || { echo "npm install failed."; read -n 1 -s -r -p "Press any key to close."; exit 1; }

echo
echo "Step 3 of 3: running the tests..."
echo
npm run test:rules 2>&1 | tee test-results.txt

echo
echo "Done. The results are also saved in test-results.txt in this folder."
read -n 1 -s -r -p "Press any key to close."
