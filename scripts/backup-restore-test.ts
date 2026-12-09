// Uji restore backup manual untuk tim TI rumah sakit:
//   pnpm backup:restore-test [nama-berkas.db]
import { listBackups, restoreTestBackup } from '../src/server/backup';
import { prisma } from '../src/server/db';

async function main(): Promise<void> {
  const requestedName = process.argv[2];
  const targetName = requestedName ?? listBackups()[0]?.name;
  if (!targetName) {
    console.error('Uji restore gagal: tidak ada berkas backup yang ditemukan.');
    process.exitCode = 1;
    return;
  }

  const result = await restoreTestBackup(targetName);
  if (result.restoreTestStatus === 'passed') {
    console.log(`Uji restore lulus: ${result.name}`);
  } else {
    console.error(`Uji restore gagal: ${result.name} (lihat log JSON di atas untuk detail).`);
    process.exitCode = 1;
  }
}

main()
  .catch((error: Error) => {
    console.error(`Uji restore gagal: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
