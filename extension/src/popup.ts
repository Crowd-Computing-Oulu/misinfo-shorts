const select = document.getElementById("modality") as HTMLSelectElement;

chrome.storage.local.get("modality").then(({ modality }) => {
  if (typeof modality === "string") select.value = modality;
});

select.addEventListener("change", () => {
  void chrome.storage.local.set({ modality: select.value });
});
