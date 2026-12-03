import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useGetConfigQuery } from "@/app/api.js";
import { Icon, SelectField } from "@/components/ui";
import { useFormat } from "@/lib/preferences.js";
import { cx } from "@/utils/cx.js";
import styles from "./Pagination.module.css";

/**
 * The page buttons: always the first and last page and the two around the current one, with "…" for each gap
 * (a gap of one page shows that page instead), so the bar never grows past seven buttons.
 */
export function pageItems(page, pages) {
  const shown = [...new Set([1, page - 1, page, page + 1, pages])]
    .filter((n) => n >= 1 && n <= pages)
    .sort((a, b) => a - b);
  const items = [];
  for (const n of shown) {
    const previous = items.at(-1);
    if (previous !== undefined && n - previous === 2) items.push(n - 1);
    else if (previous !== undefined && n - previous > 2) items.push("gap");
    items.push(n);
  }
  return items;
}

/**
 * Server pagination of every table (M-206; design A, owner 2026-12-03): the range on the left, numbered pill buttons
 * in the middle (the current page filled), rows per page on the right when `onPageSizeChange` is given. In a narrow
 * container it reads "‹ 4 / 17 ›". Hidden when everything fits on the smallest page. A page picked below the fold
 * scrolls the list (the pager's parent) back into view.
 */
export default function Pagination({
  page,
  pageSize,
  total,
  onChange,
  onPageSizeChange,
  className,
}) {
  const { t } = useTranslation();
  const format = useFormat();
  const { data: config } = useGetConfigQuery();
  const ref = useRef(null);
  // A size typed into the URL that is not offered still shows as chosen.
  const sizes = [
    ...new Set([...(config?.limits.pages.sizes ?? []), pageSize]),
  ].sort((a, b) => a - b);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= Math.min(pageSize, onPageSizeChange ? sizes[0] : pageSize))
    return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  function go(next) {
    onChange(next);
    const list = ref.current?.parentElement;
    if (list && list.getBoundingClientRect().top < 0) {
      list.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    }
  }

  const arrow = (to, icon, label) => (
    <button
      type="button"
      className={styles.arrow}
      disabled={to < 1 || to > pages}
      aria-label={label}
      title={label}
      onClick={() => go(to)}
    >
      <Icon as={icon} size={16} />
    </button>
  );

  return (
    <nav
      ref={ref}
      className={cx(styles.pagination, className)}
      aria-label={t("common:pagination.label")}
    >
      <div className={styles.bar}>
        <p className={styles.range}>
          {t("common:pagination.range", {
            from: format.number(from),
            to: format.number(to),
            total: format.number(total),
          })}
        </p>
        {pages > 1 && (
          <div className={styles.pages}>
            {arrow(page - 1, ChevronLeft, t("common:pagination.previous"))}
            <ol className={styles.numbers}>
              {pageItems(page, pages).map((item, index) =>
                item === "gap" ? (
                  <li
                    key={`gap${index}`}
                    className={styles.gap}
                    aria-hidden="true"
                  >
                    …
                  </li>
                ) : (
                  <li key={item}>
                    <button
                      type="button"
                      className={cx(
                        styles.number,
                        item === page && styles.current,
                      )}
                      aria-current={item === page ? "page" : undefined}
                      aria-label={t("common:pagination.goTo", {
                        page: format.number(item),
                      })}
                      onClick={() => item !== page && go(item)}
                    >
                      {format.number(item)}
                    </button>
                  </li>
                ),
              )}
            </ol>
            <span className={styles.compact}>
              {t("common:pagination.compact", {
                page: format.number(page),
                pages: format.number(pages),
              })}
            </span>
            {arrow(page + 1, ChevronRight, t("common:pagination.next"))}
          </div>
        )}
        {onPageSizeChange && (
          <label className={styles.size}>
            <span>{t("common:pagination.rowsPerPage")}</span>
            <SelectField
              variant="filter"
              name="pageSize"
              value={String(pageSize)}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              options={sizes.map((size) => ({
                value: String(size),
                label: format.number(size),
              }))}
            />
          </label>
        )}
      </div>
    </nav>
  );
}
