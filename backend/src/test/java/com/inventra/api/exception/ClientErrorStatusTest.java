package com.inventra.api.exception;

import com.inventra.api.BaseIntegrationTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Client mistakes must come back as 4xx. The catch-all handler in
 * {@link GlobalExceptionHandler} used to turn every one of these into a 500.
 */
@DisplayName("Client errors are 4xx, not 500")
class ClientErrorStatusTest extends BaseIntegrationTest {

    private String auth;

    @BeforeEach
    void setUp() throws Exception {
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        auth = bearer(registerTenant("err-" + suffix, "err-" + suffix + "@test.com", "Password1!"));
    }

    @Test
    void missingRequiredParameter_returns400AndNamesIt() throws Exception {
        mockMvc.perform(get("/api/v1/reports/order-summary").header("Authorization", auth))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Required parameter 'startDate' is missing"));
    }

    @Test
    void unparseableParameter_returns400AndNamesIt() throws Exception {
        mockMvc.perform(get("/api/v1/orders?status=NOT_A_STATUS").header("Authorization", auth))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Parameter 'status' has an invalid value"));
    }

    @Test
    void unsupportedMethod_returns405() throws Exception {
        mockMvc.perform(delete("/api/v1/customers").header("Authorization", auth))
                .andExpect(status().isMethodNotAllowed());
    }

    @Test
    void unknownPath_returns404() throws Exception {
        mockMvc.perform(get("/api/v1/does-not-exist").header("Authorization", auth))
                .andExpect(status().isNotFound());
    }
}
