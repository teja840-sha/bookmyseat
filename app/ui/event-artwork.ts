export function eventArtwork(category?: string | null) {
  const normalized = category?.trim().toLowerCase() ?? "";
  if (/comedy|stand.?up|theatre|theater|play/.test(normalized)) return "/artwork/comedy.jpg";
  if (/film|movie|cinema|screen/.test(normalized)) return "/artwork/cinema.jpg";
  return "/artwork/live-music.jpg";
}
