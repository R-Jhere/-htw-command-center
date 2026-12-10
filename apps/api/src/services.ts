import type { Prisma } from "@prisma/client";
export async function syncPlanningBudget(tx: any, eventId: string) {
  const event = await tx.event.findUniqueOrThrow({ where: { id: eventId } });
  const participantItems = await tx.inventoryItem.findMany({
    where: { eventId, quantityBasis: "Participants", archived: false },
  });
  for (const item of participantItems) {
    const required =
      event.finalistTeams * event.teamSize * item.unitsPerParticipant +
      item.extraQuantity;
    if (required > 100000)
      throw Object.assign(
        new Error("Calculated inventory quantity exceeds 100,000"),
        { status: 400 },
      );
    if (required !== item.required)
      await tx.inventoryItem.update({
        where: { id: item.id },
        data: { required, version: { increment: 1 } },
      });
  }
  const [awards, items, categories] = await Promise.all([
    tx.prizeAward.findMany({ where: { eventId, archived: false } }),
    tx.inventoryItem.findMany({ where: { eventId, archived: false } }),
    tx.budgetCategory.findMany({
      where: {
        eventId,
        derivedFrom: { in: ["prizes", "inventory"] },
        archived: false,
      },
    }),
  ]);
  for (const category of categories) {
    const projectedPaise =
      category.derivedFrom === "prizes"
        ? awards.reduce(
            (n: number, a: any) =>
              n + (event.prizeOption === "Option A" ? a.optionA : a.optionB),
            0,
          )
        : items.reduce((n: number, i: any) => n + i.required * i.ratePaise, 0);
    if (projectedPaise > 2_000_000_000)
      throw Object.assign(
        new Error("Derived category exceeds the supported amount"),
        { status: 400 },
      );
    await tx.budgetCategory.update({
      where: { id: category.id },
      data: {
        projectedPaise,
        version: { increment: 1 },
        ...(category.derivedFrom === "prizes"
          ? { name: "Prize pool — " + event.prizeOption }
          : {}),
      },
    });
  }
}
export async function syncSponsor(tx: any, sponsorId: string) {
  const opportunities = await tx.sponsorshipOpportunity.findMany({
    where: { sponsorId },
  });
  if (!opportunities.length) return;
  const cash = opportunities.filter((o: any) => o.contributionType === "Cash");
  const requestedPaise = cash.reduce(
      (n: number, o: any) => n + o.requestedPaise,
      0,
    ),
    committedPaise = cash.reduce(
      (n: number, o: any) => n + o.committedPaise,
      0,
    );
  if (requestedPaise > 2_000_000_000 || committedPaise > 2_000_000_000)
    throw Object.assign(
      new Error("Sponsor totals exceed the supported amount"),
      { status: 400 },
    );
  await tx.sponsor.update({
    where: { id: sponsorId },
    data: { requestedPaise, committedPaise, version: { increment: 1 } },
  });
}
export async function allRecords(model: any, args: any) {
  const result: any[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await model.findMany({
      ...args,
      orderBy: { id: "asc" },
      take: 500,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    result.push(...page);
    if (page.length < 500) break;
    cursor = page[page.length - 1].id;
  }
  return result;
}
