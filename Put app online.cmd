@echo off
rem Double-click to put the latest version of the app online.
rem The first time, a browser window opens: sign in with the Google account
rem that owns the Firebase project "behaviorchart-de09c" and click Allow.
cd /d "%~dp0"
set "PATH=C:\Program Files\nodejs;%PATH%"

echo.
echo Step 1 of 3: checking you're signed in to Firebase...
call npx firebase login
if errorlevel 1 goto failed

echo.
echo Step 2 of 3: building the app...
call npm run build
if errorlevel 1 goto failed

echo.
echo Step 3 of 3: uploading the app and the security rules...
call npx firebase deploy --only hosting,firestore:rules
if errorlevel 1 goto failed

echo.
echo Done! The app is online at https://behaviorchart-de09c.web.app
start "" "https://behaviorchart-de09c.web.app"
pause
exit /b 0

:failed
echo.
echo Something went wrong. Take a screenshot or photo of this window
echo and send it to Claude.
pause
exit /b 1
