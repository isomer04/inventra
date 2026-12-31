package com.inventra.api.product.dto;

import com.inventra.api.entity.ProductStatus;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

public record UpdateProductRequest(
        @Size(max = 100, message = "SKU must not exceed 100 characters")
        String sku,

        @Size(max = 200, message = "Name must not exceed 200 characters")
        String name,

        @Size(max = 10000, message = "Description must not exceed 10000 characters")
        String description,

        String categoryId,

        @DecimalMin(value = "0.0", inclusive = true, message = "Unit price must be >= 0")
        // Matches DECIMAL(12,2). MySQL silently rounds extra decimals, so 10.005 was stored as 10.01.
        @Digits(integer = 10, fraction = 2, message = "Unit price must have at most 10 digits and 2 decimals")
        BigDecimal unitPrice,

        @Size(max = 30, message = "Unit of measure must not exceed 30 characters")
        String unitOfMeasure,

        ProductStatus status
) {}
