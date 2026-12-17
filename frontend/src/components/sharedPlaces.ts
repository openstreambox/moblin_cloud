import {
  commonTags,
  countText,
  filtersSearch,
  groupBox,
  latestIn,
  latestSearch,
  placeLatest,
  placeTile,
  tileSearch,
  tilesIn,
  travelersIn,
  type SharedPlace,
  type Streamers,
  type TagCount,
  type TileEntry,
  type TileFilters,
  type Traveler,
  type View,
  updatedLately,
} from "../data/places";
import { shownStreamer } from "../data/remoteControl";
import { t } from "../i18n";
import type { Pin } from "./placePins";

export function sharedPlaces(options: {
  onDraw: (shown: {
    pins: Pin[];
    latest: SharedPlace[];
    travelers: Traveler[];
    tags: string[];
  }) => void;
  onWait?: () => void;
  onFail?: () => void;
  listed: boolean;
}) {
  const tiles = new Map<string, { key: string; places: TileEntry[]; tags: TagCount[] }>();
  const lists = new Map<string, { latest: SharedPlace[]; travelers: Traveler[] }>();
  const asked = new Set<string>();
  const owners = new Map<string, string>();
  const streamers: Streamers = {};
  let wanted: {
    view: View;
    filters: TileFilters;
    search: string;
    keys: string[];
    list: string | null;
  } | null = null;
  let drawn: string | null = null;
  const unlisted = { latest: [], travelers: [] };

  const draw = () => {
    if (!wanted) {
      return;
    }
    const { view, filters, search, keys, list } = wanted;
    const found = keys.flatMap((key) => tiles.get(key) ?? []);
    const shown = list === null ? unlisted : lists.get(list);
    if (found.length < keys.length || !shown) {
      return;
    }
    owners.clear();
    drawn = search;
    options.onDraw({
      tags: commonTags(found.flatMap((tile) => tile.tags)),
      latest: latestIn(view, shown.latest, filters.days, filters.updated),
      travelers: travelersIn(view, shown.travelers, filters.days, filters.updated),
      pins: found.flatMap(({ key, places }) =>
        places.map((entry, index): Pin => {
          if ("count" in entry) {
            return {
              id: `${key}/${index}`,
              latitude: entry.latitude,
              longitude: entry.longitude,
              name: t("{count} places", { count: countText(entry.count) }),
              count: entry.count,
              box: groupBox(entry),
              recent: updatedLately(entry.updatedAt),
            };
          }
          owners.set(entry.id, entry.page);
          const owner = streamers[entry.page];
          const streamer = owner && shownStreamer(owner, null);
          return {
            ...entry,
            detail: streamer?.name,
            avatar: streamer?.avatar ?? undefined,
            owner: streamer?.name,
            verified: streamer?.verified,
            accent: owner?.accent ?? undefined,
            recent: updatedLately(entry.updatedAt),
          };
        }),
      ),
    });
  };

  const isWanted = (key: string) => wanted?.keys.includes(key) || wanted?.list === key;

  const fetched = <T>(
    key: string,
    request: () => Promise<T & { streamers?: Streamers }>,
    keep: (answer: T) => void,
  ) => {
    if (asked.has(key)) {
      return;
    }
    asked.add(key);
    request()
      .then((answer) => {
        Object.assign(streamers, answer.streamers);
        keep(answer);
        if (isWanted(key)) {
          draw();
        }
      })
      .catch(() => {
        if (isWanted(key)) {
          options.onFail?.();
        }
      })
      .finally(() => asked.delete(key));
  };

  const loadTiles = (view: View, zoom: number, filters: TileFilters) => {
    const search = tileSearch(filters);
    const inView = tilesIn(view, zoom);
    const keys = inView.map(({ z, x, y }) => `${z}/${x}/${y}${search}`);
    for (const [index, tile] of inView.entries()) {
      const key = keys[index];
      if (!tiles.has(key)) {
        fetched(
          key,
          () => placeTile(tile, filters),
          (answer) => tiles.set(key, { key, places: answer.places, tags: answer.tags ?? [] }),
        );
      }
    }
    return keys;
  };

  const ask = (view: View, zoom: number, filters: TileFilters) => {
    const keys = loadTiles(view, zoom, filters);
    const list = options.listed ? latestSearch(view, filters) : null;
    if (list !== null && !lists.has(list)) {
      fetched(
        list,
        () => placeLatest(view, filters),
        (answer) =>
          lists.set(list, { latest: answer.latest ?? [], travelers: answer.travelers ?? [] }),
      );
    }
    const search = filtersSearch(filters);
    wanted = { view, filters, search, keys, list };
    const ready = keys.every((key) => tiles.has(key)) && (list === null || lists.has(list));
    if (drawn !== null && drawn !== search && !ready) {
      drawn = null;
      options.onWait?.();
    }
    draw();
  };

  const prefetch = (view: View, zoom: number, filters: TileFilters) => {
    loadTiles(view, zoom, filters);
  };

  return { ask, prefetch, owners, streamers };
}
