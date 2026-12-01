#!/usr/bin/env node

/**
 * Notlar & Hatırlatmalar Koleksiyonu Migration Scripti
 *
 * Mevcut koleksiyonlara (customers, opportunities, users, auditlogs) DOKUNMAZ.
 * Sadece yeni `notes` koleksiyonunu (yoksa) ve gerekli indeksleri güvenli şekilde oluşturur.
 *
 * Kullanım:
 *   npm run migrate:notes
 *   node scripts/migrate-notes.js --dry-run
 */

const { MongoClient } = require('mongodb');
require('dotenv').config();

const MONGODB_URI = process.env.MONGODB_URI;
const isDryRun = process.argv.includes('--dry-run');

if (!MONGODB_URI) {
  console.error('❌ MONGODB_URI ortam değişkeni bulunamadı!');
  console.error('Lütfen .env dosyasında MONGODB_URI değişkenini tanımlayın.');
  process.exit(1);
}

const REQUIRED_INDEXES = [
  {
    name: 'idx_notes_durum_hatirlatma',
    key: { durum: 1, hatirlatma_tarihi: 1 },
  },
  {
    name: 'idx_notes_musteri_id',
    key: { musteri_id: 1 },
  },
  {
    name: 'idx_notes_created_at',
    key: { createdAt: -1 },
  },
];

async function migrateNotes() {
  const client = new MongoClient(MONGODB_URI);

  try {
    console.log(`🔌 MongoDB Atlas'a bağlanılıyor...${isDryRun ? ' (DRY-RUN)' : ''}`);
    await client.connect();
    console.log('✅ MongoDB bağlantısı başarılı!');

    const db = client.db();
    const existingCollections = await db
      .listCollections({ name: 'notes' })
      .toArray();

    if (existingCollections.length === 0) {
      if (isDryRun) {
        console.log('ℹ️  [DRY-RUN] `notes` koleksiyonu henüz yok, çalıştırıldığında oluşturulacak.');
      } else {
        await db.createCollection('notes');
        console.log('✅ `notes` koleksiyonu oluşturuldu.');
      }
    } else {
      console.log('ℹ️  `notes` koleksiyonu zaten mevcut.');
    }

    const notesCollection = db.collection('notes');
    const existingIndexes =
      existingCollections.length > 0 || !isDryRun
        ? await notesCollection.indexes()
        : [];
    const existingIndexNames = new Set(existingIndexes.map((idx) => idx.name));

    for (const indexDef of REQUIRED_INDEXES) {
      const keyJson = JSON.stringify(indexDef.key);
      const alreadyExistsByKey = existingIndexes.some(
        (idx) => JSON.stringify(idx.key) === keyJson
      );

      if (existingIndexNames.has(indexDef.name) || alreadyExistsByKey) {
        console.log(`ℹ️  İndeks zaten mevcut: ${indexDef.name} (${keyJson})`);
        continue;
      }

      if (isDryRun) {
        console.log(`ℹ️  [DRY-RUN] Oluşturulacak indeks: ${indexDef.name} (${keyJson})`);
      } else {
        await notesCollection.createIndex(indexDef.key, { name: indexDef.name });
        console.log(`✅ İndeks oluşturuldu: ${indexDef.name} (${keyJson})`);
      }
    }

    const count =
      existingCollections.length > 0 || !isDryRun
        ? await notesCollection.countDocuments()
        : 0;
    console.log(`\n📊 Mevcut not sayısı: ${count}`);
    console.log('🎉 Notlar migration işlemi sorunsuz tamamlandı!');
  } catch (error) {
    console.error('❌ Migration sırasında hata oluştu:', error);
    process.exit(1);
  } finally {
    await client.close();
    console.log('🔌 MongoDB bağlantısı kapatıldı.');
  }
}

if (require.main === module) {
  migrateNotes()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('💥 Migration başarısız:', err);
      process.exit(1);
    });
}

module.exports = { migrateNotes };
