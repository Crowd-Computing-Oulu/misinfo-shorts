// Constants shared by the filler tools (lib/filler.mjs) and the feed builder
// (lib/feed.mjs).

// Seed of every seeded step, the date the draw was first made.
export const SEED = 20261203;

// Posts per category in the pool of 60, from the dataset's category shares.
// Key order is the order tools list categories in.
export const POOL_QUOTA = {
  fashion: 21,
  other: 11,
  travel: 6,
  food: 6,
  family: 5,
  interior: 4,
  beauty: 3,
  fitness: 2,
  pet: 2,
};
