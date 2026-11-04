const TIMELINE_STEPS = [
    {
        status: "REQUESTED",
        label: "Emergency Requested",
        timestamp: "createdAt",
    },
    {
        status: "HOSPITAL_ACCEPTED",
        label: "Hospital Accepted",
        timestamp: "hospitalAcceptedAt",
    },
    {
        status: "AMBULANCE_ASSIGNED",
        label: "Ambulance Assigned",
        timestamp: "ambulanceAssignedAt",
    },
    {
        status: "AMBULANCE_DISPATCHED",
        label: "Ambulance Dispatched",
        timestamp: "ambulanceDispatchedAt",
    },
    {
        status: "ARRIVING",
        label: "Ambulance Arriving",
        timestamp: "arrivingAt",
    },
    {
        status: "PATIENT_PICKED_UP",
        label: "Patient Picked Up",
        timestamp: "patientPickedUpAt",
    },
    {
        status: "HOSPITAL_ARRIVED",
        label: "Hospital Arrived",
        timestamp: "hospitalArrivedAt",
    },
    {
        status: "COMPLETED",
        label: "Emergency Completed",
        timestamp: "completedAt",
    },
];

const formatTime = (timestamp) => {
    if (!timestamp) {
        return null;
    }

    return new Date(timestamp).toLocaleString();
};

const EmergencyTimeline = ({ emergency }) => {
    if (!emergency) {
        return null;
    }

    return (
        <div
            style={{
                marginTop: "30px",
                marginBottom: "30px",
            }}
        >
            <h3>🚨 Emergency Timeline</h3>

            <div
                style={{
                    marginTop: "20px",
                }}
            >
                {TIMELINE_STEPS.map((step) => {
                    const timestamp = emergency[step.timestamp];

                    return (
                        <div
                            key={step.status}
                            style={{
                                display: "flex",
                                alignItems: "flex-start",
                                marginBottom: "18px",
                            }}
                        >
                            <div
                                style={{
                                    width: "28px",
                                    height: "28px",
                                    borderRadius: "50%",
                                    backgroundColor: timestamp
                                        ? "#22c55e"
                                        : "#d1d5db",
                                    color: timestamp
                                        ? "white"
                                        : "#6b7280",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    fontWeight: "bold",
                                    flexShrink: 0,
                                }}
                            >
                                {timestamp ? "✓" : "•"}
                            </div>

                            <div
                                style={{
                                    marginLeft: "12px",
                                }}
                            >
                                <strong>{step.label}</strong>

                                {timestamp ? (
                                    <p
                                        style={{
                                            margin: "4px 0 0",
                                            color: "#555",
                                        }}
                                    >
                                        {formatTime(timestamp)}
                                    </p>
                                ) : (
                                    <p
                                        style={{
                                            margin: "4px 0 0",
                                            color: "#999",
                                        }}
                                    >
                                        Pending
                                    </p>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default EmergencyTimeline;