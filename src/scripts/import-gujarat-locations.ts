import path from 'path';
import mongoose from 'mongoose';
import XLSX from 'xlsx';
import { config } from '../config/env.js';
import { LocationDirectory } from '../models/LocationDirectory.js';

interface ExcelVillageRow {
  District?: string;
  Taluka?: string;
  Village?: string;
  Type?: string;
  'District Code'?: number | string;
  'Taluka Code'?: number | string;
  'Village Code'?: number | string;
}

async function main() {
  const filePath = path.resolve(process.cwd(), 'Gujarat District Taluka Village List.xlsx');
  console.log(`Reading Excel file: ${filePath}`);

  const wb = XLSX.readFile(filePath);
  const sheetName = wb.SheetNames.includes('All Villages') ? 'All Villages' : wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<ExcelVillageRow>(ws);

  console.log(`Parsed ${rows.length} rows from "${sheetName}". Connecting to MongoDB...`);
  await mongoose.connect(config.mongodbUri);

  const docs = rows
    .map((r) => {
      const district = String(r.District || '').trim();
      const taluka = String(r.Taluka || '').trim();
      const village = String(r.Village || '').trim();
      if (!district || !taluka || !village) return null;

      return {
        state: 'Gujarat',
        district,
        taluka,
        village,
        type: r.Type ? String(r.Type).trim() : undefined,
        districtCode: r['District Code'] ? Number(r['District Code']) : undefined,
        talukaCode: r['Taluka Code'] ? Number(r['Taluka Code']) : undefined,
        villageCode: r['Village Code'] ? Number(r['Village Code']) : undefined,
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null);

  console.log(`Replacing existing Gujarat records in LocationDirectory with ${docs.length} rows...`);
  await LocationDirectory.deleteMany({ state: 'Gujarat' });

  const BATCH_SIZE = 2000;
  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = docs.slice(i, i + BATCH_SIZE);
    await LocationDirectory.insertMany(batch, { ordered: false });
  }

  const [districtCount, talukaCount, villageCount] = await Promise.all([
    LocationDirectory.distinct('district', { state: 'Gujarat' }).then((d) => d.length),
    LocationDirectory.distinct('taluka', { state: 'Gujarat' }).then((t) => t.length),
    LocationDirectory.countDocuments({ state: 'Gujarat' }),
  ]);

  console.log(
    `Import complete! Gujarat -> ${districtCount} districts, ${talukaCount} talukas, ${villageCount} villages stored in MongoDB.`
  );
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Import failed:', err);
  process.exit(1);
});
