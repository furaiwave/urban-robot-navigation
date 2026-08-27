import { BadRequestException, PipeTransform } from '@nestjs/common';
import { z } from 'zod';

/**
 * Пайп, що звужує `unknown` з тіла запиту до типу, виведеного зі схеми.
 *
 * `unknown` тут виправданий: до валідації про payload справді нічого не відомо,
 * а generic-параметр `S` гарантує, що на виході стоїть саме `z.output<S>`.
 */
export class ZodValidationPipe<S extends z.ZodTypeAny> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Некоректний формат запиту',
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          error: issue.message,
        })),
      });
    }
    return result.data;
  }
}
