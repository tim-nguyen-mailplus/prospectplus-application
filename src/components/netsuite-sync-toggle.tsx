'use client'

import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

interface NetSuiteSyncToggleProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
  id?: string
}

/**
 * Admin-only toggle asking whether an address edit/addition should be synced
 * to NetSuite. Defaults to false ("No").
 */
export function NetSuiteSyncToggle({
  checked,
  onCheckedChange,
  disabled = false,
  id = "sync-with-netsuite",
}: NetSuiteSyncToggleProps) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 p-3">
      <div className="space-y-0.5 pr-3">
        <Label htmlFor={id} className="text-sm font-medium text-foreground cursor-pointer">
          Sync with NetSuite?
        </Label>
        <p className="text-xs text-muted-foreground">
          {checked
            ? "Address changes will be synced to NetSuite."
            : "Address changes will not be synced to NetSuite."}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span
          className={cn(
            "text-xs font-semibold",
            checked ? "text-emerald-700" : "text-slate-500"
          )}
        >
          {checked ? "Yes" : "No"}
        </span>
        <Switch
          id={id}
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={disabled}
        />
      </div>
    </div>
  )
}
