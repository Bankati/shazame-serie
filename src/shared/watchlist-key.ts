/** Clé d'un titre dans la liste de suivi (U18) : type et identifiant TMDB. */
export function watchlistKey(item: { mediaType: "movie" | "tv"; tmdbId: number }): string {
  return `${item.mediaType}-${item.tmdbId}`;
}
