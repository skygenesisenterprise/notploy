import { Network, Plus, Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "sonner";
import { AlertBlock } from "@/components/shared/alert-block";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { api } from "@/utils/api";

interface Props {
	gameServerId: string;
}

export const ShowGameServerNetworking = ({ gameServerId }: Props) => {
	const utils = api.useUtils();
	const { data: ports } = api.gameServer.ports.useQuery({ gameServerId });
	const { data: permissions } = api.user.getPermissions.useQuery();
	const canEdit = permissions?.service.create ?? false;

	const [publishedPort, setPublishedPort] = useState("25565");
	const [targetPort, setTargetPort] = useState("25565");
	const [protocol, setProtocol] = useState<"tcp" | "udp">("tcp");

	const invalidate = async () => {
		await utils.gameServer.ports.invalidate({ gameServerId });
	};

	const allocate = api.gameServer.allocatePort.useMutation({
		onSuccess: async () => {
			toast.success("Port allocated");
			await invalidate();
		},
		onError: (error) => toast.error(error.message),
	});

	const remove = api.gameServer.removePort.useMutation({
		onSuccess: async () => {
			toast.success("Port removed");
			await invalidate();
		},
		onError: (error) => toast.error(error.message),
	});

	const onAdd = (event: React.FormEvent) => {
		event.preventDefault();
		allocate.mutate({
			gameServerId,
			publishedPort: Number(publishedPort),
			targetPort: Number(targetPort),
			protocol,
			publishMode: "host",
		});
	};

	return (
		<div className="flex flex-col gap-4">
			<AlertBlock type="info">
				Game traffic is published directly on the host. Ports must be reachable
				from your players network; Notploy does not configure router port
				forwarding. The RCON/admin port is never published publicly.
			</AlertBlock>

			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<Network className="size-5" />
						Published ports
					</CardTitle>
					<CardDescription>
						TCP and UDP allocations for this game server.
					</CardDescription>
				</CardHeader>
				<CardContent className="flex flex-col gap-4">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>Host port</TableHead>
								<TableHead>Container port</TableHead>
								<TableHead>Protocol</TableHead>
								<TableHead>Mode</TableHead>
								{canEdit && <TableHead className="w-10" />}
							</TableRow>
						</TableHeader>
						<TableBody>
							{ports?.length ? (
								ports.map((port) => (
									<TableRow key={port.portId}>
										<TableCell className="font-medium">
											{port.publishedPort}
										</TableCell>
										<TableCell>{port.targetPort}</TableCell>
										<TableCell>
											<Badge variant="secondary">
												{port.protocol.toUpperCase()}
											</Badge>
										</TableCell>
										<TableCell>{port.publishMode}</TableCell>
										{canEdit && (
											<TableCell>
												<Button
													variant="ghost"
													size="icon"
													onClick={() =>
														remove.mutate({ gameServerId, portId: port.portId })
													}
													isLoading={remove.isPending}
												>
													<Trash className="size-4 text-red-500" />
												</Button>
											</TableCell>
										)}
									</TableRow>
								))
							) : (
								<TableRow>
									<TableCell
										colSpan={canEdit ? 5 : 4}
										className="text-center text-muted-foreground"
									>
										No ports allocated.
									</TableCell>
								</TableRow>
							)}
						</TableBody>
					</Table>

					{canEdit && (
						<form
							onSubmit={onAdd}
							className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_10rem_auto]"
						>
							<div className="space-y-1">
								<Label htmlFor="published-port">Host port</Label>
								<Input
									id="published-port"
									type="number"
									min={1}
									max={65535}
									value={publishedPort}
									onChange={(event) => setPublishedPort(event.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<Label htmlFor="target-port">Container port</Label>
								<Input
									id="target-port"
									type="number"
									min={1}
									max={65535}
									value={targetPort}
									onChange={(event) => setTargetPort(event.target.value)}
								/>
							</div>
							<div className="space-y-1">
								<Label>Protocol</Label>
								<Select
									value={protocol}
									onValueChange={(value) => setProtocol(value as "tcp" | "udp")}
								>
									<SelectTrigger>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="tcp">TCP</SelectItem>
										<SelectItem value="udp">UDP</SelectItem>
									</SelectContent>
								</Select>
							</div>
							<Button type="submit" isLoading={allocate.isPending}>
								<Plus className="size-4" />
								Add port
							</Button>
						</form>
					)}
				</CardContent>
			</Card>
		</div>
	);
};
