/** Une offre telle que le compte la lit (`my_opportunity`), avec la ligne gardée de son groupe de doublons (091). */
export interface OfferLine {
  id: string;
  url: string | null;
  source: string | null;
  duplicate_of?: string | null;
}
