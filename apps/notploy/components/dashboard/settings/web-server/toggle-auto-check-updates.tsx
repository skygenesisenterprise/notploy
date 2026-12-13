import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useAutoCheckUpdates } from "@/hooks/use-auto-check-updates";

export const ToggleAutoCheckUpdates = ({ disabled }: { disabled: boolean }) => {
	// The hook owns the stored value and notifies the sidebar, which restarts or
	// stops its polling interval when the switch changes.
	const { enabled, setEnabled } = useAutoCheckUpdates();

	return (
		<div className="flex items-center gap-4">
			<Switch
				checked={enabled}
				onCheckedChange={setEnabled}
				id="autoCheckUpdatesToggle"
				disabled={disabled}
			/>
			<Label className="text-primary" htmlFor="autoCheckUpdatesToggle">
				Automatically check for new updates
			</Label>
		</div>
	);
};
