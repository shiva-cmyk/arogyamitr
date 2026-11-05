// ABDM (Ayushman Bharat Digital Mission) gateway adapter.
// See docs/ABDM_INTEGRATION.md for what is implemented and what is next.
const { getAbdmConfig } = require("./config");
const gateway = require("./gatewayClient");
const abha = require("./abha");

module.exports = {
    getAbdmConfig,
    ...gateway,
    ...abha,
};
