import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { ReportService } from '../../core/services/report.service';
import { lastThirtyDays } from '../../core/utils/dates';
import { OrderSummaryReportComponent } from './order-summary-report/order-summary-report';
import { StockMovementsReportComponent } from './stock-movements-report/stock-movements-report';

/** The API requires startDate and endDate, so opening a report without them always failed. */
describe('report pages load with a date range', () => {
  const service = {
    getOrderSummary: vi.fn().mockReturnValue(of({ ordersByStatus: [], totalOrders: 0, totalGmv: 0 })),
    getStockMovements: vi.fn().mockReturnValue(of({ movements: [] })),
  };

  it.each([
    { name: 'order summary', component: OrderSummaryReportComponent, call: service.getOrderSummary },
    { name: 'stock movements', component: StockMovementsReportComponent, call: service.getStockMovements },
  ])('$name', ({ component, call }) => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ReportService, useValue: service }],
    });

    TestBed.createComponent(component as Type<unknown>).detectChanges();

    expect(call).toHaveBeenCalledWith(expect.objectContaining(lastThirtyDays()));
  });
});
