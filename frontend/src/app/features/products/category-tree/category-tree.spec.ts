import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { CategoryService } from '../../../core/services/category.service';
import { Category } from '../../../models';
import { CategoryTreeComponent } from './category-tree';

describe('CategoryTreeComponent', () => {
  const category = (id: string, parentId?: string) => ({ id, name: id, parentId }) as Category;

  function setup(categories: Category[]) {
    TestBed.configureTestingModule({
      imports: [CategoryTreeComponent],
      providers: [
        provideRouter([]),
        { provide: CategoryService, useValue: { getCategories: () => of(categories) } },
      ],
    });
    const fixture = TestBed.createComponent(CategoryTreeComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it('indents by depth even when the API lists a child before its parent', () => {
    const component = setup([category('c-grandchild', 'b-child'), category('b-child', 'a-root'), category('a-root')]);

    expect(component.flattenedCategories().map(n => [n.id, n.level]))
      .toEqual([['a-root', 0], ['b-child', 1], ['c-grandchild', 2]]);
  });

  it('builds a path even when stored data contains a cycle', () => {
    const [a, b] = [category('a', 'b'), category('b', 'a')];
    const component = setup([a, b]);

    expect(component.getCategoryPath(a)).toBe('b > a');
  });
});
