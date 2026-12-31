import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { InventoryItem } from '../../../models/inventory.model';
import { LowStockAlertsComponent } from './low-stock-alerts';

describe('LowStockAlertsComponent', () => {
  it('lists an item whose stock is mostly reserved, with what is left', () => {
    TestBed.configureTestingModule({
      imports: [LowStockAlertsComponent],
      providers: [provideRouter([])],
    });
    const fixture = TestBed.createComponent(LowStockAlertsComponent);
    fixture.componentRef.setInput('products', [
      { id: 'i1', productName: 'Widget', productSku: 'W-1', quantityOnHand: 100, quantityReserved: 95, reorderPoint: 10 },
    ] as InventoryItem[]);
    fixture.detectChanges();

    const badge: HTMLElement | null = fixture.nativeElement.querySelector('.low-stock__qty-badge');
    expect(badge?.textContent?.trim()).toBe('5');
  });
});
