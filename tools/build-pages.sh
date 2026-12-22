#!/bin/sh
# بناء موقع Cloudflare Pages: ينسخ ملفات الموقع فقط إلى dist/
# فلا تُنشر ملفات التطوير (.claude، README، الأدوات) على الرابط الرسمي.
# إعدادات المشروع في Cloudflare: Build command = sh tools/build-pages.sh ، Build output = dist
set -e
rm -rf dist
mkdir -p dist
cp index.html sw.js manifest.webmanifest _headers dist/
cp -R icons dist/icons
cp -R fonts dist/fonts
echo "dist ready:"; ls -R dist
