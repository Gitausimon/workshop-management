import '../src/utils/env.js';
import { prisma } from '../src/utils/prisma.js';
import { seedDatabase } from '../src/utils/seed.js';

if (import.meta.url === `file://${process.argv[1]}`) {
  seedDatabase()
    .then((res) => {
      console.log('Seed completed:', res);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}

