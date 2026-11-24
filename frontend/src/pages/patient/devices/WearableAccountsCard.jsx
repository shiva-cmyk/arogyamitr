import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Cloud, Link2, Unplug } from "lucide-react";
import { useTranslation } from "react-i18next";

import { api } from "../../../lib/api";
import { formatNumber, formatRelative } from "../../../lib/format";
import { Badge, Button, Card, Modal, Spinner } from "../../../components/ui";

// Shown in this order; names and descriptions in devices.json.
const CLOUD_PROVIDERS = ["withings", "terra"];

const STATUS_TONE = { ACTIVE: "success", PENDING: "info", ERROR: "danger", REVOKED: "warning" };

const connectionName = (t, connection) =>
    connection.provider === "terra" && connection.sourceName
        ? t("cloud.via", { source: connection.sourceName })
        : t(`cloud.providers.${CLOUD_PROVIDERS.includes(connection.provider) ? connection.provider : "terra"}.name`);

const DisconnectDialog = ({ connection, onClose }) => {
    const { t } = useTranslation("devices");
    const queryClient = useQueryClient();
    const remove = useMutation({
        mutationFn: () => api(`/wearables/connections/${connection._id}`, { method: "DELETE" }),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["patient", "wearables"] });
            onClose();
        },
    });

    return (
        <Modal
            title={t("cloud.confirm.title")}
            onClose={onClose}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>{t("common:actions.cancel")}</Button>
                    <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>{t("cloud.confirm.confirm")}</Button>
                </>
            }
        >
            <p>{t("cloud.confirm.body", { provider: connectionName(t, connection) })}</p>
            {remove.isError && <p className="error" role="alert">{remove.error.message}</p>}
        </Modal>
    );
};

export const WearableAccountsCard = () => {
    const { t } = useTranslation("devices");
    const [disconnecting, setDisconnecting] = useState(null);

    const providers = useQuery({
        queryKey: ["patient", "wearables", "providers"],
        queryFn: () => api("/wearables/providers"),
    });
    const connections = useQuery({
        queryKey: ["patient", "wearables", "connections"],
        queryFn: () => api("/wearables/connections"),
    });

    const connect = useMutation({
        mutationFn: (provider) => api(`/wearables/${provider}/connect`, { method: "POST" }),
        // The provider's sign-in page; it sends the browser back to us.
        onSuccess: (data) => window.location.assign(data.url),
    });

    const configured = (slug) => providers.data?.find((p) => p.provider === slug)?.configured;

    return (
        <Card title={t("cloud.title")}>
            <div className="stack">
                <p className="muted">{t("cloud.intro")}</p>

                <ul className="device-provider-list">
                    {CLOUD_PROVIDERS.map((slug) => (
                        <li key={slug} className="device-provider">
                            <div className="stack-sm">
                                <strong>{t(`cloud.providers.${slug}.name`)}</strong>
                                <span className="subtle">{t(`cloud.providers.${slug}.description`)}</span>
                            </div>
                            {providers.isPending ? (
                                <Spinner />
                            ) : configured(slug) ? (
                                <Button
                                    size="sm"
                                    loading={connect.isPending && connect.variables === slug}
                                    disabled={connect.isPending}
                                    aria-label={t("cloud.connectAria", { provider: t(`cloud.providers.${slug}.name`) })}
                                    onClick={() => connect.mutate(slug)}
                                >
                                    <Link2 size={16} aria-hidden /> {t("cloud.connect")}
                                </Button>
                            ) : (
                                <Badge>{t("cloud.availableSoon")}</Badge>
                            )}
                        </li>
                    ))}
                </ul>
                {connect.isError && <p className="error" role="alert">{connect.error.message}</p>}

                <div className="stack-sm">
                    <h3 className="device-subheading">{t("cloud.connected")}</h3>
                    {connections.isPending ? (
                        <Spinner />
                    ) : connections.isError ? (
                        <p className="error" role="alert">{connections.error.message}</p>
                    ) : connections.data.length === 0 ? (
                        <p className="muted">{t("cloud.none")}</p>
                    ) : (
                        <ul className="device-provider-list">
                            {connections.data.map((connection) => (
                                <li key={connection._id} className="device-provider">
                                    <div className="stack-sm">
                                        <span className="row">
                                            <Cloud size={16} aria-hidden />
                                            <strong>{connectionName(t, connection)}</strong>
                                            <Badge tone={STATUS_TONE[connection.status]}>{t(`cloud.status.${connection.status}`)}</Badge>
                                        </span>
                                        <span className="subtle">
                                            {connection.lastSyncAt
                                                ? t("cloud.lastSync", { time: formatRelative(connection.lastSyncAt) })
                                                : t("cloud.neverSynced")}
                                            {" · "}
                                            {t("cloud.readings", { count: connection.readingsCount, formatted: formatNumber(connection.readingsCount) })}
                                        </span>
                                        {connection.status === "ERROR" && <span className="error">{t("cloud.reauthorize")}</span>}
                                        {connection.status === "REVOKED" && <span className="subtle">{t("cloud.revokedHint")}</span>}
                                    </div>
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        aria-label={t("cloud.disconnectAria", { provider: connectionName(t, connection) })}
                                        onClick={() => setDisconnecting(connection)}
                                    >
                                        <Unplug size={16} aria-hidden /> {t("cloud.disconnect")}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </div>

            {disconnecting && <DisconnectDialog connection={disconnecting} onClose={() => setDisconnecting(null)} />}
        </Card>
    );
};
