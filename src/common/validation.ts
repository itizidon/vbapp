import { ValidationPipe } from "@nestjs/common";
/** Shared by the real bootstrap and GraphQL regression tests. */
export function createValidationPipe() {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
}
