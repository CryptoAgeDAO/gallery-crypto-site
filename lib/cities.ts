// Cities a dealer can be placed in on the world map. Names are matched without case,
// spaces or punctuation, so "Los Angeles", "los-angeles" and "LA" all work.
export const CITIES: Record<string, [number, number, string]> = {
  // [lat, lon, display name]
  losangeles: [34.05, -118.24, 'Los Angeles'], la: [34.05, -118.24, 'Los Angeles'],
  pasadena: [34.15, -118.14, 'Pasadena'], santamonica: [34.02, -118.49, 'Santa Monica'],
  longbeach: [33.77, -118.19, 'Long Beach'], palmsprings: [33.83, -116.55, 'Palm Springs'],
  sandiego: [32.72, -117.16, 'San Diego'], sanfrancisco: [37.77, -122.42, 'San Francisco'],
  oakland: [37.8, -122.27, 'Oakland'], portland: [45.52, -122.68, 'Portland'],
  seattle: [47.61, -122.33, 'Seattle'], lasvegas: [36.17, -115.14, 'Las Vegas'],
  phoenix: [33.45, -112.07, 'Phoenix'], denver: [39.74, -104.99, 'Denver'],
  austin: [30.27, -97.74, 'Austin'], dallas: [32.78, -96.8, 'Dallas'], houston: [29.76, -95.37, 'Houston'],
  chicago: [41.88, -87.63, 'Chicago'], detroit: [42.33, -83.05, 'Detroit'], nashville: [36.16, -86.78, 'Nashville'],
  atlanta: [33.75, -84.39, 'Atlanta'], miami: [25.76, -80.19, 'Miami'], neworleans: [29.95, -90.07, 'New Orleans'],
  newyork: [40.71, -74.01, 'New York'], nyc: [40.71, -74.01, 'New York'], brooklyn: [40.68, -73.94, 'Brooklyn'],
  philadelphia: [39.95, -75.17, 'Philadelphia'], boston: [42.36, -71.06, 'Boston'], washington: [38.9, -77.04, 'Washington'],
  toronto: [43.65, -79.38, 'Toronto'], montreal: [45.5, -73.57, 'Montreal'], vancouver: [49.28, -123.12, 'Vancouver'],
  mexicocity: [19.43, -99.13, 'Mexico City'], saopaulo: [-23.55, -46.63, 'São Paulo'], buenosaires: [-34.6, -58.38, 'Buenos Aires'],
  london: [51.51, -0.13, 'London'], manchester: [53.48, -2.24, 'Manchester'], paris: [48.86, 2.35, 'Paris'],
  antwerp: [51.22, 4.4, 'Antwerp'], brussels: [50.85, 4.35, 'Brussels'], amsterdam: [52.37, 4.9, 'Amsterdam'],
  berlin: [52.52, 13.4, 'Berlin'], munich: [48.14, 11.58, 'Munich'], copenhagen: [55.68, 12.57, 'Copenhagen'],
  stockholm: [59.33, 18.07, 'Stockholm'], milan: [45.46, 9.19, 'Milan'], florence: [43.77, 11.26, 'Florence'],
  rome: [41.9, 12.5, 'Rome'], madrid: [40.42, -3.7, 'Madrid'], barcelona: [41.39, 2.17, 'Barcelona'],
  lisbon: [38.72, -9.14, 'Lisbon'], zurich: [47.38, 8.54, 'Zurich'], geneva: [46.2, 6.14, 'Geneva'],
  vienna: [48.21, 16.37, 'Vienna'], istanbul: [41.01, 28.98, 'Istanbul'], dubai: [25.2, 55.27, 'Dubai'],
  tokyo: [35.68, 139.69, 'Tokyo'], osaka: [34.69, 135.5, 'Osaka'], kyoto: [35.01, 135.77, 'Kyoto'],
  nagoya: [35.18, 136.91, 'Nagoya'], fukuoka: [33.59, 130.4, 'Fukuoka'], sapporo: [43.06, 141.35, 'Sapporo'],
  seoul: [37.57, 126.98, 'Seoul'], shanghai: [31.23, 121.47, 'Shanghai'], beijing: [39.9, 116.41, 'Beijing'],
  hongkong: [22.32, 114.17, 'Hong Kong'], taipei: [25.03, 121.57, 'Taipei'], bangkok: [13.76, 100.5, 'Bangkok'],
  singapore: [1.35, 103.82, 'Singapore'], sydney: [-33.87, 151.21, 'Sydney'], melbourne: [-37.81, 144.96, 'Melbourne'],
  auckland: [-36.85, 174.76, 'Auckland'],
  東京: [35.68, 139.69, 'Tokyo'], 大阪: [34.69, 135.5, 'Osaka'], 京都: [35.01, 135.77, 'Kyoto'],
};

export const CITY_NAMES = Array.from(new Set(Object.values(CITIES).map((c) => c[2]))).sort();

export function locate(city?: string | null): { lat: number; lon: number; name: string } | null {
  if (!city) return null;
  const k = city.toLowerCase().split(',')[0].replace(/[\s\-_.'’]/g, '').replace(/[éè]/g, 'e').replace(/ã/g, 'a');
  const c = CITIES[k];
  return c ? { lat: c[0], lon: c[1], name: c[2] } : null;
}

/** Position on the 1000 x 400 world map. */
export function project(lat: number, lon: number) {
  return { x: ((lon + 180) / 360) * 1000, y: ((84 - lat) / 360) * 1000 };
}
