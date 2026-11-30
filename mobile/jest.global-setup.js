// Day boundaries (daily steps, "today") depend on the phone's time zone.
// Tests run in India Standard Time, like the app's users.
module.exports = async () => {
    process.env.TZ = "Asia/Kolkata";
};
