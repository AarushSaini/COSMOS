/**
 * compress-images.js
 * Run this ONCE locally before deploying to Netlify to shrink images.
 *
 * Usage:
 *   npm install sharp          (one-time install)
 *   node compress-images.js
 *
 * What it does:
 *   - Compresses all Planet/*.jpeg and Satellite/*.jpeg
 *   - Replaces originals (backs up to originals/ first)
 *   - Target: ~200 KB per image (down from ~3 MB each)
 */

const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const DIRS = ['Planet', 'Satellite'];
const QUALITY = 75;   // JPEG quality (1-100). 75 is visually lossless at ~200KB.
const MAX_WIDTH = 800; // Resize to max 800px wide — plenty for card thumbnails.

async function compressDir(dir) {
    const backupDir = path.join(dir, '../originals', dir);
    if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
    }

    const files = fs.readdirSync(dir).filter(f => /\.(jpg|jpeg|png)$/i.test(f));
    console.log(`\n📁 Processing ${files.length} files in ${dir}/`);

    for (const file of files) {
        const inputPath = path.join(dir, file);
        const backupPath = path.join(backupDir, file);
        const originalSize = fs.statSync(inputPath).size;

        // Backup original (skip if already backed up)
        if (!fs.existsSync(backupPath)) {
            fs.copyFileSync(inputPath, backupPath);
        }

        // Compress in-place
        const buffer = await sharp(inputPath)
            .resize({ width: MAX_WIDTH, withoutEnlargement: true })
            .jpeg({ quality: QUALITY, mozjpeg: true })
            .toBuffer();

        fs.writeFileSync(inputPath, buffer);
        const newSize = buffer.length;
        const pct = Math.round((1 - newSize / originalSize) * 100);

        console.log(`  ✅ ${file}: ${kb(originalSize)} KB → ${kb(newSize)} KB  (-${pct}%)`);
    }
}

function kb(bytes) {
    return Math.round(bytes / 1024);
}

(async () => {
    console.log('🚀 COSMOS Image Compressor — Starting...');
    for (const dir of DIRS) {
        if (fs.existsSync(dir)) {
            await compressDir(dir);
        } else {
            console.warn(`⚠️  Directory not found: ${dir}`);
        }
    }
    console.log('\n🎉 Done! Originals backed up to ./originals/');
    console.log('   Run this from inside the Aarav project folder.');
})();
