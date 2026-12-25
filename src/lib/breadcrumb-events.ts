export interface HeaderBreadcrumbDetail {
  entityName?: string | null;
  entityHref?: string;
}

export const HEADER_BREADCRUMB_EVENT = 'prospectplus:breadcrumb';

export function setHeaderBreadcrumb(detail: HeaderBreadcrumbDetail | null) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<HeaderBreadcrumbDetail | null>(HEADER_BREADCRUMB_EVENT, { detail }));
}
