import { useQuery } from "@tanstack/react-query";
import {
    Battery,
    Bluetooth,
    BluetoothOff,
    Droplet,
    Gauge,
    HeartPulse,
    RefreshCw,
    Scale,
    Thermometer,
    Unplug,
    Wind,
} from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, Badge, Button, Card } from "../../../components/ui";
import { bluetoothStatus, DEVICE_TYPES } from "../../../lib/ble";
import { formatRelative, formatTime } from "../../../lib/format";
import { useActingFor } from "../../../lib/actingFor";
import { vitalLabel } from "../../../lib/vitals";
import { UploadAlerts } from "./UploadAlerts";
import { useBleDevice } from "./useBleDevice";

const ICONS = {
    HEART_RATE: HeartPulse,
    BLOOD_PRESSURE: Gauge,
    PULSE_OXIMETER: Wind,
    THERMOMETER: Thermometer,
    SCALE: Scale,
    GLUCOSE: Droplet,
};

const UNITS = { HEART_RATE: "bpm", SPO2: "%", TEMPERATURE: "°C", WEIGHT: "kg", BLOOD_GLUCOSE: "mg/dL", BLOOD_PRESSURE: "mmHg" };

const STATE_TONE = { connected: "success", error: "danger", connecting: "info", requesting: "info" };

const ReadingValue = ({ reading }) => (
    <span className="device-reading-value">
        {reading.type === "BLOOD_PRESSURE" ? `${reading.systolic}/${reading.diastolic}` : reading.value}{" "}
        <span className="subtle">{UNITS[reading.type]}</span>
    </span>
);

const Unsupported = ({ status, onManualEntry }) => {
    const { t } = useTranslation("devices");

    return (
        <Alert tone="info" icon={BluetoothOff} title={t(`ble.${status}.title`)}>
            <div className="stack-sm">
                <span>{t(`ble.${status}.body`)}</span>
                {onManualEntry && (
                    <span>
                        <Button size="sm" variant="secondary" onClick={onManualEntry}>{t("ble.manualEntry")}</Button>
                    </span>
                )}
            </div>
        </Alert>
    );
};

export const BluetoothCard = ({ onManualEntry }) => {
    const { t } = useTranslation("devices");
    const actingFor = useActingFor();
    const ble = useBleDevice();

    // Re-checked whenever the card mounts (Bluetooth may have been turned on).
    const support = useQuery({ queryKey: ["ble", "status"], queryFn: () => bluetoothStatus(), gcTime: 0 });
    const status = support.data;
    const busy = ble.state === "requesting" || ble.state === "connecting";
    const active = ble.deviceType && ble.state !== "idle";

    return (
        <Card title={t("ble.title")}>
            <div className="stack">
                <p className="muted">{t("ble.intro")}</p>

                {status && status !== "available" ? (
                    <Unsupported status={status} onManualEntry={onManualEntry} />
                ) : (
                    <>
                        {actingFor && <p className="subtle">{t("ble.actingFor", { name: actingFor.name })}</p>}

                        <div className="device-type-grid" role="group" aria-label={t("ble.typesLabel")}>
                            {DEVICE_TYPES.map((type) => {
                                const Icon = ICONS[type];
                                return (
                                    <Button
                                        key={type}
                                        variant={ble.deviceType === type && active ? "primary" : "secondary"}
                                        className="device-type-button"
                                        disabled={busy || !status}
                                        aria-label={t("ble.connectType", { type: t(`ble.types.${type}`) })}
                                        onClick={() => ble.start(type)}
                                    >
                                        <Icon size={20} aria-hidden />
                                        <span>{t(`ble.types.${type}`)}</span>
                                    </Button>
                                );
                            })}
                        </div>

                        {active && (
                            <div className="device-panel stack-sm">
                                <div className="row-between">
                                    <span className="row">
                                        <Bluetooth size={18} aria-hidden />
                                        <strong>{ble.deviceName || t("ble.unnamed")}</strong>
                                    </span>
                                    <span className="row" role="status">
                                        {ble.battery !== null && (
                                            <Badge>
                                                <Battery size={14} aria-hidden /> {t("ble.battery", { level: ble.battery })}
                                            </Badge>
                                        )}
                                        <Badge tone={STATE_TONE[ble.state]}>{t(`ble.state.${ble.state}`)}</Badge>
                                    </span>
                                </div>

                                <div className="device-live" aria-live="polite" aria-atomic="true">
                                    {ble.latest ? (
                                        <div className="stack-sm">
                                            <span className="subtle">{t("ble.live", { time: formatTime(ble.latest.at) })}</span>
                                            <div className="device-readings">
                                                {ble.latest.readings.map((reading) => (
                                                    <span key={reading.type} className="stat">
                                                        <ReadingValue reading={reading} />
                                                        <span className="stat-label">{vitalLabel(reading.type)}</span>
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        ble.state === "connected" && (
                                            <span className="muted">
                                                {ble.deviceType === "GLUCOSE" && !ble.racp ? t("ble.glucoseWaiting") : t("ble.waiting")}
                                            </span>
                                        )
                                    )}
                                </div>

                                {ble.deviceType === "HEART_RATE" && ble.state === "connected" && (
                                    <p className="subtle">{t("ble.streamNote")}</p>
                                )}
                                {ble.racp && <p className="subtle">{t(`ble.racp.${ble.racp === "SUCCESS" || ble.racp === "NO_RECORDS_FOUND" ? ble.racp : "other"}`)}</p>}

                                {ble.lastUpload && (
                                    <p className="subtle" role="status">
                                        {t("ble.lastUploaded", { time: formatRelative(ble.lastUpload.at) })}{" "}
                                        {t("ble.uploadSummary", {
                                            accepted: ble.lastUpload.result?.accepted ?? 0,
                                            duplicates: ble.lastUpload.result?.duplicates ?? 0,
                                            rejected: ble.lastUpload.result?.rejected?.length ?? 0,
                                        })}
                                    </p>
                                )}
                                {ble.lastUpload?.result?.rejected?.map((r) => (
                                    <p key={r.index} className="error">{t("ble.rejected", { reason: r.reason })}</p>
                                ))}
                                {ble.uploadError !== null && <p className="error" role="alert">{t("ble.uploadFailed", { message: ble.uploadError })}</p>}
                                {ble.problem && <p className="error" role="alert">{t(`ble.errors.${["connect", "request", "parse", "racp"].includes(ble.problem) ? ble.problem : "connect"}`)}</p>}

                                <div className="row">
                                    {ble.state === "connected" && (
                                        <Button size="sm" variant="secondary" onClick={ble.disconnect}>
                                            <Unplug size={16} aria-hidden /> {t("ble.disconnect")}
                                        </Button>
                                    )}
                                    {(ble.state === "disconnected" || ble.state === "error") && (
                                        <Button size="sm" variant="secondary" onClick={ble.reconnect}>
                                            <RefreshCw size={16} aria-hidden /> {t("ble.reconnect")}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}

                        <UploadAlerts alerts={ble.alerts} onDismiss={ble.dismissAlerts} />

                        {onManualEntry && (
                            <p className="subtle">
                                <Button size="sm" variant="ghost" onClick={onManualEntry}>{t("ble.manualEntry")}</Button>
                            </p>
                        )}
                    </>
                )}
            </div>
        </Card>
    );
};
