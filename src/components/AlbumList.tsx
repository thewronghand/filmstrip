'use client';

import { LockClosedIcon } from '@heroicons/react/24/outline';
import { Icon } from '@astryxdesign/core/Icon';
import { pixel, proportional, Table, useTableSelection, useTableSelectionState, type TableColumn } from '@astryxdesign/core/Table';
import { useMemo, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import { albumPhotoLabel, type AlbumItem } from '@/lib/album-gallery';
import { albumSettingsText, cameraName, filmName, savedOnText, takenOnText } from '@/lib/album-list';
import type { Camera, Film } from '@/lib/models';

interface AlbumListRow extends Record<string, unknown> { id: string; item: AlbumItem }
interface Props {
  items: readonly AlbumItem[];
  urls: Record<string, string>;
  cameras: readonly Camera[];
  films: readonly Film[];
  selected: Set<string>;
  onSelectedChange: Dispatch<SetStateAction<Set<string>>>;
  disabled: boolean;
  /** 첫 페이지를 불러오는 중이면 빈 목록 문구를 숨긴다 */
  loading: boolean;
  onView: (item: AlbumItem) => void;
  onImageError: (item: AlbumItem) => void;
  onImageLoad: (item: AlbumItem, image: HTMLImageElement) => void;
}

// 좁은 화면(모바일 편집기와 같은 경계)에서는 썸네일·파일명·촬영일만 보인다
const NARROW_QUERY = '(max-width: 767px)';
function subscribeNarrow(onChange: () => void) {
  const query = window.matchMedia(NARROW_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const narrowSnapshot = () => window.matchMedia(NARROW_QUERY).matches;
const serverNarrowSnapshot = () => false;
const NARROW_COLUMNS = new Set(['thumbnail', 'name', 'taken']);

function ListThumbnail({ item, url, label, disabled, onView, onImageError, onImageLoad }: { item: AlbumItem; url?: string; label: string; disabled: boolean; onView: () => void; onImageError: () => void; onImageLoad: (image: HTMLImageElement) => void }) {
  // 격자 타일과 같이: CORS 응답을 못 받으면 일반 이미지로 다시 보여 준다
  const [nonCorsUrls, setNonCorsUrls] = useState<Set<string>>(() => new Set());
  const nonCors = url ? nonCorsUrls.has(url) : false;
  return <button type="button" className="album-list-thumbnail" tabIndex={-1} aria-hidden="true" disabled={disabled} onClick={onView}>
    {item.placeholder && <img className="album-list-placeholder" src={item.placeholder} alt="" aria-hidden="true" />}
    {url && <img key={`${url}:${nonCors ? 'display' : 'cors'}`} className="album-list-image" crossOrigin={nonCors ? undefined : 'anonymous'} src={url} alt="" onLoad={(event) => onImageLoad(event.currentTarget)} onError={() => {
      if (!nonCors) setNonCorsUrls((current) => new Set(current).add(url));
      else onImageError();
    }} />}
  </button>;
}

export function AlbumList({ items, urls, cameras, films, selected, onSelectedChange, disabled, loading, onView, onImageError, onImageLoad }: Props) {
  const narrow = useSyncExternalStore(subscribeNarrow, narrowSnapshot, serverNarrowSnapshot);
  const rows = useMemo<AlbumListRow[]>(() => items.map((item) => ({ id: item.id, item })), [items]);
  const { selectionConfig } = useTableSelectionState<AlbumListRow>({ data: rows, idKey: 'id', selectedKeys: selected, setSelectedKeys: onSelectedChange, getIsItemEnabled: () => !disabled });
  const selection = useTableSelection<AlbumListRow>({ ...selectionConfig, getRowLabel: (row) => albumPhotoLabel(row.item), hasRowHighlight: true });

  const columns = (() => {
    const all: TableColumn<AlbumListRow>[] = [
      { key: 'thumbnail', header: <span className="visually-hidden">썸네일</span>, width: pixel(64), resizable: false, renderCell: (row) => <ListThumbnail item={row.item} url={urls[row.item.thumbnail_key]} label={albumPhotoLabel(row.item)} disabled={disabled} onView={() => onView(row.item)} onImageError={() => onImageError(row.item)} onImageLoad={(image) => onImageLoad(row.item, image)} /> },
      { key: 'name', header: '파일명', width: proportional(2, { minWidth: 120 }), renderCell: (row) => {
        const label = albumPhotoLabel(row.item);
        return <button type="button" className="album-list-name" aria-label={`앨범 사진 보기: ${label}${row.item.is_public ? '' : ' (비공개)'}`} disabled={disabled} onClick={() => onView(row.item)}>{label}</button>;
      } },
      { key: 'taken', header: '촬영일', width: pixel(104), renderCell: (row) => takenOnText(row.item.taken_on) },
      { key: 'camera', header: '카메라', width: proportional(1, { minWidth: 100 }), renderCell: (row) => cameraName(row.item.camera_id, cameras) },
      { key: 'film', header: '필름', width: proportional(1, { minWidth: 100 }), renderCell: (row) => filmName(row.item.film_id, films) },
      { key: 'settings', header: '촬영 설정', width: proportional(2, { minWidth: 140 }), renderCell: (row) => albumSettingsText(row.item, cameras) },
      { key: 'public', header: '공개', width: pixel(64), align: 'center', renderCell: (row) => row.item.is_public
        ? <span className="visually-hidden">공개</span>
        : <span className="album-list-private"><Icon icon={LockClosedIcon} /><span className="visually-hidden">비공개</span></span> },
      { key: 'saved', header: '저장일', width: pixel(104), renderCell: (row) => savedOnText(row.item.updated_at) },
    ];
    return narrow ? all.filter((column) => NARROW_COLUMNS.has(column.key)) : all;
  })();

  return <div className="album-list">
    <Table<AlbumListRow> data={rows} columns={columns} idKey="id" density="compact" hasHover textOverflow="truncate" emptyState={loading ? false : <p className="album-list-empty">사진이 없습니다.</p>} plugins={{ selection }} />
  </div>;
}
