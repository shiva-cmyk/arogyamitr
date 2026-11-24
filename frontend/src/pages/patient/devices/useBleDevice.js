import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { api } from "../../../lib/api";
import { BleSession } from "../../../lib/ble";

const uploadReadings = (readings) => api("/vitals/batch", { method: "POST", body: { readings } });

// One Bluetooth device at a time: state, the latest reading, battery,
// upload results and alerts for the UI. The session does the work (see
// lib/ble/session.js); this only mirrors its events into React state.
export const useBleDevice = () => {
    const queryClient = useQueryClient();
    const sessionRef = useRef(null);
    const [deviceType, setDeviceType] = useState(null);
    const [state, setState] = useState("idle");
    const [deviceName, setDeviceName] = useState(null);
    const [battery, setBattery] = useState(null);
    const [latest, setLatest] = useState(null);
    const [lastUpload, setLastUpload] = useState(null);
    const [uploadError, setUploadError] = useState(null);
    const [alerts, setAlerts] = useState([]);
    const [problem, setProblem] = useState(null);
    const [racp, setRacp] = useState(null);

    const onEvent = (event) => {
        switch (event.type) {
            case "state":
                setState(event.state);
                break;
            case "device":
                setDeviceName(event.name);
                break;
            case "battery":
                setBattery(event.level);
                break;
            case "measurement":
                if (event.readings.length) setLatest({ readings: event.readings, at: new Date() });
                break;
            case "uploaded":
                setUploadError(null);
                setLastUpload({ result: event.result, at: new Date() });
                if (event.result?.alerts?.length) setAlerts((current) => [...event.result.alerts, ...current].slice(0, 5));
                queryClient.invalidateQueries({ queryKey: ["patient", "vitals"] });
                break;
            case "uploadFailed":
                setUploadError(event.error?.message || "");
                break;
            case "racp":
                setRacp(event.result);
                break;
            case "error":
                setProblem(event.stage);
                break;
            default:
        }
    };

    const start = async (type) => {
        await sessionRef.current?.dispose();
        setDeviceType(type);
        setDeviceName(null);
        setBattery(null);
        setLatest(null);
        setLastUpload(null);
        setUploadError(null);
        setProblem(null);
        setRacp(null);

        const session = new BleSession({ deviceType: type, upload: uploadReadings, onEvent });
        sessionRef.current = session;
        await session.request();
    };

    const disconnect = () => sessionRef.current?.disconnect();

    const reconnect = () => {
        setProblem(null);
        return sessionRef.current?.connect();
    };

    const dismissAlerts = () => setAlerts([]);

    // Leaving the page disconnects (and sends anything still buffered).
    useEffect(() => () => {
        sessionRef.current?.dispose();
    }, []);

    return {
        deviceType,
        state,
        deviceName,
        battery,
        latest,
        lastUpload,
        uploadError,
        alerts,
        problem,
        racp,
        start,
        disconnect,
        reconnect,
        dismissAlerts,
    };
};
