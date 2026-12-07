import { prisma } from '@/server/db';
import { actorFromUserId, type Actor } from '@/server/identity';
import type { InspectionLineInput } from '@/server/workflow';

export async function actorByUsername(username: string): Promise<Actor> {
  const user = await prisma.user.findUniqueOrThrow({ where: { username } });
  const actor = await actorFromUserId(user.id);
  if (!actor) throw new Error(`Akun ${username} tidak aktif atau tidak lengkap`);
  return actor;
}

/** Hasil inspeksi lengkap dan baik untuk setiap komponen set kasus ini. */
export async function allGood(caseCode: string): Promise<InspectionLineInput[]> {
  const found = await prisma.reprocessingCase.findFirstOrThrow({
    where: { code: caseCode },
    include: { recipe: { include: { components: true } } },
  });
  return found.recipe.components.map((component) => ({
    componentId: component.id,
    actual: component.quantity,
    condition: 'OK' as const,
  }));
}

/** Jumlah komponen harapan menurut versi resep set yang berlaku. */
export async function expectedOf(setTemplateId: string): Promise<number> {
  const recipe = await prisma.setRecipe.findFirstOrThrow({
    where: { setTemplateId },
    orderBy: { version: 'desc' },
    include: { components: true },
  });
  return recipe.components.reduce((sum, item) => sum + item.quantity, 0);
}
