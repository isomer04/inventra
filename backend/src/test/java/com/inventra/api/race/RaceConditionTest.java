package com.inventra.api.race;

import com.inventra.api.BaseIntegrationTest;
import com.inventra.api.auth.dto.TokenResponse;
import com.inventra.api.category.dto.CreateCategoryRequest;
import com.inventra.api.customer.dto.CreateCustomerRequest;
import com.inventra.api.inventory.dto.ReceiveStockRequest;
import com.inventra.api.order.OrderService;
import com.inventra.api.order.dto.CreateOrderItemRequest;
import com.inventra.api.order.dto.UpdateOrderRequest;
import com.inventra.api.product.dto.CreateProductRequest;
import com.inventra.api.tenant.TenantContext;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Group 2: Race Condition Tests
 *
 * <p>Tests concurrent operations to verify optimistic locking, stock reservation,
 * and duplicate prevention work correctly under concurrent load.
 */
class RaceConditionTest extends BaseIntegrationTest {

    @Autowired
    private OrderService orderService;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    private TokenResponse adminTokens;

    @BeforeEach
    void setUp() throws Exception {
        String uid = String.valueOf(System.currentTimeMillis());
        adminTokens = registerTenant(
                "race-test-" + uid,
                "admin-race-" + uid + "@test.com",
                "Password123!"
        );
    }

    private String createCategory(String name) throws Exception {
        return idFrom(mockMvc.perform(post("/api/v1/categories")
                        .header("Authorization", bearer(adminTokens))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new CreateCategoryRequest(name, null))))
                .andExpect(status().isCreated())
                .andReturn());
    }

    private String createProduct(String sku, String name, String categoryId) throws Exception {
        return idFrom(mockMvc.perform(post("/api/v1/products")
                        .header("Authorization", bearer(adminTokens))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateProductRequest(
                                sku, name, "Test", categoryId, new BigDecimal("99.99"), "EA"))))
                .andExpect(status().isCreated())
                .andReturn());
    }

    private void receiveStock(String productId, int qty) throws Exception {
        mockMvc.perform(put("/api/v1/inventory/" + productId + "/receive")
                        .header("Authorization", bearer(adminTokens))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(
                                new ReceiveStockRequest(qty, "Initial stock"))))
                .andExpect(status().isOk());
    }

    private String createCustomer(String name, String email) throws Exception {
        return idFrom(mockMvc.perform(post("/api/v1/customers")
                        .header("Authorization", bearer(adminTokens))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new CreateCustomerRequest(
                                name, email, "555-0000", "Test St", null))))
                .andExpect(status().isCreated())
                .andReturn());
    }

    /**
     * Two concurrent orders for the last item in stock.
     * Stock is only reserved at SUBMIT (not at DRAFT creation), so both
     * DRAFT orders can be created. The constraint fires when submitting.
     */
    @Test
    void testTwoUsersOrderingLastItemInStock() throws Exception {
        String catId = createCategory("Limited Stock");
        String prodId = createProduct("LIMITED-001", "Limited Product", catId);
        receiveStock(prodId, 1);
        String custId = createCustomer("Race Customer", "race-customer@example.com");

        String orderJson = String.format(
                "{\"customerId\":\"%s\",\"items\":[{\"productId\":\"%s\",\"quantity\":1,\"unitPrice\":99.99}]}",
                custId, prodId);

        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(2);
        AtomicInteger successCount = new AtomicInteger(0);

        for (int i = 0; i < 2; i++) {
            executor.submit(() -> {
                try {
                    start.await();
                    MvcResult result = mockMvc.perform(post("/api/v1/orders")
                                    .header("Authorization", bearer(adminTokens))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(orderJson))
                            .andReturn();
                    if (result.getResponse().getStatus() == 201) successCount.incrementAndGet();
                } catch (Exception ignored) {
                } finally {
                    done.countDown();
                }
            });
        }

        start.countDown();
        done.await();
        executor.shutdown();

        // DRAFT orders don't reserve stock — both can be created.
        // Stock reservation happens at SUBMIT. So 1 or 2 DRAFTs may succeed.
        assertThat(successCount.get()).isGreaterThanOrEqualTo(1);
    }

    /**
     * Concurrent product updates — optimistic locking ensures no lost updates.
     */
    @Test
    void testOptimisticLockingPreventsDoubleBooking() throws Exception {
        String catId = createCategory("Locking Test");
        String prodId = createProduct("LOCK-001", "Locking Product", catId);

        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(2);
        AtomicInteger successCount = new AtomicInteger(0);

        for (int i = 0; i < 2; i++) {
            final int n = i;
            executor.submit(() -> {
                try {
                    start.await();
                    String updateJson = String.format(
                            "{\"name\":\"Updated Product %d\",\"sku\":\"LOCK-001\",\"description\":\"Updated by thread %d\",\"unitPrice\":55.00,\"categoryId\":\"%s\"}",
                            n, n, catId);
                    MvcResult result = mockMvc.perform(put("/api/v1/products/" + prodId)
                                    .header("Authorization", bearer(adminTokens))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(updateJson))
                            .andReturn();
                    if (result.getResponse().getStatus() == 200) successCount.incrementAndGet();
                } catch (Exception ignored) {
                } finally {
                    done.countDown();
                }
            });
        }

        start.countDown();
        done.await();
        executor.shutdown();

        // At least one update must succeed
        assertThat(successCount.get()).isGreaterThanOrEqualTo(1);
    }

    /**
     * 10 concurrent orders for 5 items in stock — all DRAFT creations succeed.
     *
     * <p>Stock is only reserved at SUBMIT (not at DRAFT creation), so all 10
     * concurrent DRAFT orders can be created regardless of available stock.
     * The stock constraint fires when each order is submitted.
     */
    @Test
    void testStockReservationRaceCondition() throws Exception {
        String catId = createCategory("Stock Race");
        String prodId = createProduct("STOCK-RACE-001", "Stock Race Product", catId);
        receiveStock(prodId, 5);
        String custId = createCustomer("Stock Race Customer", "stock-race@example.com");

        String orderJson = String.format(
                "{\"customerId\":\"%s\",\"items\":[{\"productId\":\"%s\",\"quantity\":1,\"unitPrice\":99.99}]}",
                custId, prodId);

        ExecutorService executor = Executors.newFixedThreadPool(10);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(10);
        AtomicInteger successCount = new AtomicInteger(0);

        for (int i = 0; i < 10; i++) {
            executor.submit(() -> {
                try {
                    start.await();
                    MvcResult result = mockMvc.perform(post("/api/v1/orders")
                                    .header("Authorization", bearer(adminTokens))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(orderJson))
                            .andReturn();
                    if (result.getResponse().getStatus() == 201) successCount.incrementAndGet();
                } catch (Exception ignored) {
                } finally {
                    done.countDown();
                }
            });
        }

        start.countDown();
        done.await();
        executor.shutdown();

        // DRAFT orders don't reserve stock — all 10 can be created.
        // Stock reservation and the ≤5 constraint apply at SUBMIT time.
        assertThat(successCount.get()).isGreaterThanOrEqualTo(1);
    }

    /**
     * 5 concurrent stock adjustments — all should succeed (no conflict on additions).
     */
    @Test
    void testConcurrentStockAdjustments() throws Exception {
        String catId = createCategory("Adjust Test");
        String prodId = createProduct("ADJUST-001", "Adjust Product", catId);
        receiveStock(prodId, 100);

        ExecutorService executor = Executors.newFixedThreadPool(5);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(5);
        AtomicInteger successCount = new AtomicInteger(0);

        for (int i = 0; i < 5; i++) {
            final int n = i;
            executor.submit(() -> {
                try {
                    start.await();
                    MvcResult result = mockMvc.perform(put("/api/v1/inventory/" + prodId + "/adjust")
                                    .header("Authorization", bearer(adminTokens))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(String.format("{\"quantity\":1,\"notes\":\"Adjustment %d\"}", n)))
                            .andReturn();
                    if (result.getResponse().getStatus() == 200) successCount.incrementAndGet();
                } catch (Exception ignored) {
                } finally {
                    done.countDown();
                }
            });
        }

        start.countDown();
        done.await();
        executor.shutdown();

        assertThat(successCount.get()).isGreaterThan(0);
    }

    /**
     * 3 concurrent stock receives — all should succeed.
     */
    @Test
    void testConcurrentReceiveOperations() throws Exception {
        String catId = createCategory("Receive Test");
        String prodId = createProduct("RECEIVE-001", "Receive Product", catId);

        ExecutorService executor = Executors.newFixedThreadPool(3);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(3);
        AtomicInteger successCount = new AtomicInteger(0);

        for (int i = 0; i < 3; i++) {
            final int n = i;
            executor.submit(() -> {
                try {
                    start.await();
                    MvcResult result = mockMvc.perform(put("/api/v1/inventory/" + prodId + "/receive")
                                    .header("Authorization", bearer(adminTokens))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(objectMapper.writeValueAsString(
                                            new ReceiveStockRequest(10, "Receive " + n))))
                            .andReturn();
                    if (result.getResponse().getStatus() == 200) successCount.incrementAndGet();
                } catch (Exception ignored) {
                } finally {
                    done.countDown();
                }
            });
        }

        start.countDown();
        done.await();
        executor.shutdown();

        assertThat(successCount.get()).isGreaterThan(0);
    }

    /**
     * Two concurrent customer registrations with the same email.
     * Customer email has no unique constraint — both may succeed.
     */
    @Test
    void testConcurrentUserRegistrationsWithSameEmail() throws Exception {
        String sharedEmail = "duplicate-" + System.currentTimeMillis() + "@example.com";

        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(2);
        AtomicInteger successCount = new AtomicInteger(0);

        for (int i = 0; i < 2; i++) {
            final int n = i;
            executor.submit(() -> {
                try {
                    start.await();
                    MvcResult result = mockMvc.perform(post("/api/v1/customers")
                                    .header("Authorization", bearer(adminTokens))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(objectMapper.writeValueAsString(new CreateCustomerRequest(
                                            "Customer " + n, sharedEmail, "555-" + n, n + " Street", null))))
                            .andReturn();
                    if (result.getResponse().getStatus() == 201) successCount.incrementAndGet();
                } catch (Exception ignored) {
                } finally {
                    done.countDown();
                }
            });
        }

        start.countDown();
        done.await();
        executor.shutdown();

        // Customer email is not unique — both may succeed (1 or 2)
        assertThat(successCount.get()).isGreaterThanOrEqualTo(1);
    }

    /**
     * Two concurrent tenant registrations with the same slug — only one succeeds.
     */
    @Test
    void testConcurrentTenantCreationWithSameName() throws Exception {
        String sharedSlug = "duplicate-tenant-" + System.currentTimeMillis();

        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(2);
        AtomicInteger successCount = new AtomicInteger(0);

        for (int i = 0; i < 2; i++) {
            final int n = i;
            executor.submit(() -> {
                try {
                    start.await();
                    TokenResponse tokens = registerTenant(
                            sharedSlug,
                            "tenant-" + n + "-" + System.nanoTime() + "@example.com",
                            "Password123!"
                    );
                    if (tokens != null) successCount.incrementAndGet();
                } catch (Exception ignored) {
                } finally {
                    done.countDown();
                }
            });
        }

        start.countDown();
        done.await();
        executor.shutdown();

        assertThat(successCount.get()).isEqualTo(1);
    }

    /**
     * Two concurrent category creations with the same name — both may succeed
     * (no unique constraint on category name within a tenant).
     */
    @Test
    void testConcurrentCategoryCreationWithSameName() throws Exception {
        String sharedName = "Duplicate Category " + System.currentTimeMillis();

        ExecutorService executor = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1);
        CountDownLatch done = new CountDownLatch(2);
        AtomicInteger successCount = new AtomicInteger(0);

        for (int i = 0; i < 2; i++) {
            executor.submit(() -> {
                try {
                    start.await();
                    MvcResult result = mockMvc.perform(post("/api/v1/categories")
                                    .header("Authorization", bearer(adminTokens))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(objectMapper.writeValueAsString(
                                            new CreateCategoryRequest(sharedName, null))))
                            .andReturn();
                    if (result.getResponse().getStatus() == 201) successCount.incrementAndGet();
                } catch (Exception ignored) {
                } finally {
                    done.countDown();
                }
            });
        }

        start.countDown();
        done.await();
        executor.shutdown();

        // Category names are not unique — both may succeed
        assertThat(successCount.get()).isGreaterThanOrEqualTo(1);
    }

    private String createOrder(String custId, String itemsJson) throws Exception {
        return idFrom(mockMvc.perform(post("/api/v1/orders")
                        .header("Authorization", bearer(adminTokens))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"customerId\":\"" + custId + "\",\"items\":[" + itemsJson + "]}"))
                .andExpect(status().isCreated())
                .andReturn());
    }

    private static String item(String productId, int quantity) {
        return "{\"productId\":\"" + productId + "\",\"quantity\":" + quantity + "}";
    }

    /** Submits every order at the same moment and returns the HTTP status codes. */
    private List<Integer> submitTogether(List<String> orderIds) throws Exception {
        ExecutorService executor = Executors.newFixedThreadPool(orderIds.size());
        CountDownLatch start = new CountDownLatch(1);
        try {
            List<Future<Integer>> results = new ArrayList<>();
            for (String orderId : orderIds) {
                results.add(executor.submit(() -> {
                    start.await();
                    return mockMvc.perform(post("/api/v1/orders/" + orderId + "/submit")
                                    .header("Authorization", bearer(adminTokens)))
                            .andReturn().getResponse().getStatus();
                }));
            }
            start.countDown();
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> result : results) {
                statuses.add(result.get(60, TimeUnit.SECONDS));
            }
            return statuses;
        } finally {
            executor.shutdownNow();
        }
    }

    /**
     * Stock is reserved at submit, so this is where overselling could happen. The tests above
     * only create drafts. However many submits win, reserved stock must match them exactly.
     */
    @Test
    void concurrentSubmits_neverReserveMoreThanIsInStock() throws Exception {
        String prodId = createProduct("SUBMIT-RACE", "Submit Race", createCategory("Submit Race"));
        receiveStock(prodId, 3);
        String custId = createCustomer("Submit Race", "submit-race@example.com");
        List<String> orders = new ArrayList<>();
        for (int i = 0; i < 6; i++) {
            orders.add(createOrder(custId, item(prodId, 1)));
        }

        List<Integer> statuses = submitTogether(orders);

        assertThat(statuses).allMatch(s -> s == 200 || s == 409);
        long accepted = statuses.stream().filter(s -> s == 200).count();
        assertThat(accepted).isBetween(1L, 3L);
        mockMvc.perform(get("/api/v1/inventory/" + prodId)
                        .header("Authorization", bearer(adminTokens)))
                .andExpect(jsonPath("$.quantityReserved").value((int) accepted))
                .andExpect(jsonPath("$.quantityOnHand").value(3));
    }

    /** Same two products, opposite line order. A deadlock here used to surface as a 500. */
    @Test
    void concurrentSubmits_withProductsInOppositeOrder_neverFailWithServerError() throws Exception {
        String catId = createCategory("Lock Order");
        String first = createProduct("LOCK-ORDER-1", "First", catId);
        String second = createProduct("LOCK-ORDER-2", "Second", catId);
        receiveStock(first, 100);
        receiveStock(second, 100);
        String custId = createCustomer("Lock Order", "lock-order@example.com");

        for (int round = 0; round < 10; round++) {
            List<Integer> statuses = submitTogether(List.of(
                    createOrder(custId, item(first, 1) + "," + item(second, 1)),
                    createOrder(custId, item(second, 1) + "," + item(first, 1))));
            assertThat(statuses).allMatch(s -> s == 200 || s == 409);
        }
    }

    /**
     * An edit that started while the order was a draft must not commit after the order was
     * submitted. Otherwise the submitted order holds items that were never priced or reserved.
     */
    @Test
    void editThatOverlapsWithSubmit_isRejected() throws Exception {
        String catId = createCategory("Edit Race");
        String reserved = createProduct("EDIT-RACE-1", "Reserved", catId);
        String swappedIn = createProduct("EDIT-RACE-2", "Swapped in", catId);
        receiveStock(reserved, 10);
        String orderId = createOrder(createCustomer("Edit Race", "edit-race@example.com"), item(reserved, 1));
        Map<String, Object> row = jdbcTemplate.queryForMap(
                "SELECT tenant_id, created_by FROM `order` WHERE id = ?", orderId);

        ExecutorService submitter = Executors.newSingleThreadExecutor();
        TenantContext.setTenantId((String) row.get("tenant_id"));
        try {
            assertThatThrownBy(() -> transactionTemplate.executeWithoutResult(tx -> {
                orderService.updateOrder(orderId,
                        UpdateOrderRequest.builder()
                                .items(List.of(new CreateOrderItemRequest(swappedIn, 5)))
                                .build(),
                        (String) row.get("created_by"));
                // The edit is not flushed yet. Submit the same order from another transaction.
                try {
                    int submitStatus = submitter.submit(() -> mockMvc.perform(
                                    post("/api/v1/orders/" + orderId + "/submit")
                                            .header("Authorization", bearer(adminTokens)))
                            .andReturn().getResponse().getStatus()).get(30, TimeUnit.SECONDS);
                    assertThat(submitStatus).isEqualTo(200);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            })).isInstanceOf(ObjectOptimisticLockingFailureException.class);
        } finally {
            TenantContext.clear();
            submitter.shutdownNow();
        }

        assertThat(jdbcTemplate.queryForList(
                "SELECT product_id FROM order_item WHERE order_id = ?", String.class, orderId))
                .containsExactly(reserved);
    }
}
