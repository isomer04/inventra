import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { DashboardComponent } from './dashboard';
import { DashboardOverview } from '../../models/dashboard.model';
import { InventoryItem } from '../../models/inventory.model';

describe('DashboardComponent', () => {
  let component: DashboardComponent;
  let fixture: ComponentFixture<DashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should count low and out-of-stock items by available quantity, like the inventory page', () => {
    const item = (quantityOnHand: number, quantityReserved: number) =>
      ({ quantityOnHand, quantityReserved, reorderPoint: 10 }) as InventoryItem;
    component.data.set({
      inventorySummary: { totalSkus: 5 },
      // 100 on hand but 95 reserved is low, 20 on hand and 20 reserved is out of stock.
      lowStockItems: [item(100, 95), item(20, 20)],
    } as DashboardOverview);

    expect(component.stockHealthSummary()).toEqual({ inStock: 3, lowStock: 1, outOfStock: 1 });
  });
});
