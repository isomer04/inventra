import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ProductService } from '../../../core/services/product.service';
import { StockMovementService } from '../../../core/services/stock-movement.service';
import { MovementType, StockMovement } from '../../../models';
import { MovementHistoryComponent } from './movement-history';

describe('MovementHistoryComponent', () => {
  function setup(movements: Partial<StockMovement>[]) {
    const getMovements = vi.fn().mockReturnValue(
      of({ content: movements, number: 0, size: 20, totalElements: movements.length, totalPages: 1 }));
    TestBed.configureTestingModule({
      imports: [MovementHistoryComponent],
      providers: [
        provideRouter([]),
        { provide: StockMovementService, useValue: { getMovements } },
        { provide: ProductService, useValue: { getProduct: vi.fn().mockReturnValue(of({ id: 'p1' })) } },
      ],
    });
    const fixture = TestBed.createComponent(MovementHistoryComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, getMovements };
  }

  it('sends the picked days as ISO date-times, which is what the API accepts', () => {
    const { component, getMovements } = setup([]);

    component.startDate = '2026-01-01';
    component.endDate = '2026-01-31';
    component.onFilterChange();

    expect(getMovements).toHaveBeenLastCalledWith(expect.objectContaining({
      startDate: new Date(2026, 0, 1).toISOString(),
      endDate: new Date(2026, 0, 31, 23, 59, 59, 999).toISOString(),
    }));
  });

  it('labels each row with its movement type, not with an order status', () => {
    const { fixture } = setup(Object.values(MovementType).map((type, i) =>
      ({ id: `m${i}`, productId: 'p1', type, quantity: 1, createdAt: '2026-01-01T00:00:00Z' })));

    const labels = [...fixture.nativeElement.querySelectorAll('.status-badge')]
      .map((el: Element) => el.textContent?.trim());
    expect(labels).toEqual(['Receipt', 'Adjustment', 'Reservation', 'Reservation Release', 'Deduction']);
  });
});
