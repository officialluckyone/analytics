import { useState, Fragment } from "react";
import type React from "react";
import { ChevronDown, ChevronRight, Download } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export interface PeriodTableRow {
  key: string;
  label: string;
  values: (string | number | null)[];
  total?: string | number | null;
  indent?: boolean;
  bold?: boolean;
  muted?: boolean;
}

export interface PeriodTableRowGroup {
  key: string;
  label: string;
  collapsible?: boolean;
  rows: PeriodTableRow[];
  headerValues?: (string | number | null)[];
  headerTotal?: string | number | null;
  headerAction?: React.ReactNode;
}

export interface PeriodTableProps {
  periods: Array<{ label: string; sublabel?: string }>;
  rowGroups: PeriodTableRowGroup[];
  isLoading?: boolean;
  title?: string;
  onExportCsv?: () => void;
}

export function PeriodTable({ periods, rowGroups, isLoading, title, onExportCsv }: PeriodTableProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  function toggleGroup(key: string) {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  if (isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-10 w-full rounded-md" />
        {[1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-8 w-full rounded-md" />
        ))}
      </div>
    );
  }

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      {(title || onExportCsv) && (
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          {title && <p className="text-sm font-semibold text-foreground">{title}</p>}
          {onExportCsv && (
            <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5" onClick={onExportCsv}>
              <Download className="w-3.5 h-3.5" />
              CSV
            </Button>
          )}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[600px]">
          <thead>
            <tr className="bg-muted/50 border-b border-border">
              <th className="text-left px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap w-48 sticky left-0 bg-muted/50">
                Metric
              </th>
              {periods.map((p, i) => (
                <th
                  key={i}
                  className="text-right px-3 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap min-w-[90px]"
                >
                  <div>{p.label}</div>
                  {p.sublabel && (
                    <div className="text-[10px] font-normal text-muted-foreground/60 normal-case tracking-normal">
                      {p.sublabel}
                    </div>
                  )}
                </th>
              ))}
              <th className="text-right px-4 py-2.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide whitespace-nowrap min-w-[90px] bg-muted/80">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {rowGroups.map((group) => {
              const isCollapsed = collapsed[group.key];
              return (
                <Fragment key={group.key}>
                  <tr
                    className={cn(
                      "border-b border-border bg-muted/30",
                      group.collapsible && "cursor-pointer select-none hover:bg-muted/50 transition-colors"
                    )}
                    onClick={group.collapsible ? () => toggleGroup(group.key) : undefined}
                  >
                    <td className="px-4 py-2 sticky left-0 bg-muted/30">
                      <div className="flex items-center gap-1.5">
                        {group.collapsible && (
                          isCollapsed
                            ? <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                            : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-foreground uppercase tracking-wide">
                          {group.label}
                        </span>
                        {group.headerAction && (
                          <span onClick={(e) => e.stopPropagation()} className="ml-auto">
                            {group.headerAction}
                          </span>
                        )}
                      </div>
                    </td>
                    {group.headerValues
                      ? group.headerValues.map((v, i) => (
                          <td key={i} className="text-right px-3 py-2 text-xs font-semibold text-foreground whitespace-nowrap">
                            {v ?? "—"}
                          </td>
                        ))
                      : periods.map((_, i) => (
                          <td key={i} className="px-3 py-2" />
                        ))
                    }
                    <td className="text-right px-4 py-2 text-xs font-semibold text-foreground whitespace-nowrap bg-muted/50">
                      {group.headerTotal ?? ""}
                    </td>
                  </tr>
                  {!isCollapsed &&
                    group.rows.map((row) => (
                      <tr
                        key={`row-${group.key}-${row.key}`}
                        className="border-b border-border last:border-0 hover:bg-muted/20 transition-colors"
                      >
                        <td className={cn(
                          "px-4 py-2 text-xs whitespace-nowrap sticky left-0 bg-card",
                          row.indent ? "pl-8" : "",
                          row.bold ? "font-semibold text-foreground" : "text-muted-foreground"
                        )}>
                          {row.label}
                        </td>
                        {row.values.map((v, i) => (
                          <td
                            key={i}
                            className={cn(
                              "text-right px-3 py-2 text-xs whitespace-nowrap",
                              row.bold ? "font-semibold text-foreground" : "text-foreground",
                              v === null ? "text-muted-foreground" : ""
                            )}
                          >
                            {v !== null && v !== undefined ? v : "—"}
                          </td>
                        ))}
                        <td className="text-right px-4 py-2 text-xs font-semibold text-foreground whitespace-nowrap bg-muted/20">
                          {row.total !== null && row.total !== undefined ? row.total : "—"}
                        </td>
                      </tr>
                    ))
                  }
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
