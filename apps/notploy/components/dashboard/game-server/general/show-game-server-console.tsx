import { PaperPlaneTilt, TerminalWindow } from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "sonner";
import { AlertBlock } from "@/components/shared/alert-block";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/utils/api";

interface Props {
	gameServerId: string;
}

export const ShowGameServerConsole = ({ gameServerId }: Props) => {
	const { data: permissions } = api.user.getPermissions.useQuery();
	const canSendCommands = permissions?.deployment.create ?? false;
	const [command, setCommand] = useState("");
	const [output, setOutput] = useState<string[]>([]);

	const { data: logs, isPending } = api.gameServer.readLogs.useQuery(
		{ gameServerId, tail: 200 },
		{
			refetchInterval: 5000,
		},
	);

	const sendCommand = api.gameServer.command.useMutation({
		onSuccess: (result) => {
			const lines = [result.stdout, result.stderr].filter(Boolean);
			if (lines.length > 0) {
				setOutput((previous) => [...previous, ...lines].slice(-50));
			}
			setCommand("");
		},
		onError: (error) => toast.error(error.message),
	});

	const onSubmit = (event: React.FormEvent) => {
		event.preventDefault();
		const value = command.trim();
		if (!value) {
			return;
		}
		sendCommand.mutate({ gameServerId, command: value });
	};

	return (
		<div className="flex flex-col gap-4">
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<TerminalWindow className="size-5" />
						Console
					</CardTitle>
					<CardDescription>
						Live bounded container logs. Commands are sent through the
						server-side RCON channel, never through a Docker or host shell.
					</CardDescription>
				</CardHeader>
				<CardContent className="flex flex-col gap-4">
					<pre className="h-[40vh] overflow-auto rounded-md border bg-muted/40 p-4 text-xs leading-5 whitespace-pre-wrap">
						{isPending ? "Loading logs..." : logs || "No logs yet."}
					</pre>

					{output.length > 0 && (
						<div className="space-y-1 rounded-md border p-3 text-sm">
							<p className="text-xs text-muted-foreground">Last responses</p>
							{output.map((line, index) => (
								<pre
									key={`${index}-${line}`}
									className="whitespace-pre-wrap text-xs"
								>
									{line}
								</pre>
							))}
						</div>
					)}

					{canSendCommands ? (
						<form onSubmit={onSubmit} className="flex gap-2">
							<Input
								value={command}
								onChange={(event) => setCommand(event.target.value)}
								placeholder="say Welcome to the server"
								maxLength={2000}
							/>
							<Button
								type="submit"
								isLoading={sendCommand.isPending}
								disabled={!command.trim()}
							>
								<PaperPlaneTilt className="size-4" />
								Send
							</Button>
						</form>
					) : (
						<AlertBlock type="info">
							You do not have permission to send game commands.
						</AlertBlock>
					)}
				</CardContent>
			</Card>
		</div>
	);
};
