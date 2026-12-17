export const SURFACES = ["serp", "chat", "feed"] as const;
export const MODALITIES = ["video", "carousel", "infographic", "text"] as const;

export type Surface = (typeof SURFACES)[number];
export type Modality = (typeof MODALITIES)[number];
export type Condition = { surface: Surface; modality: Modality };

// deterministic cell order used for tie-breaking in balanced assignment
export const CELLS: Condition[] = SURFACES.flatMap((surface) =>
  MODALITIES.map((modality) => ({ surface, modality }))
);
