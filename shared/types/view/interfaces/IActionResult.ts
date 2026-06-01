export interface IActionResult<Type> {
    Success: boolean;
    Message: string;
    ResponseObject: Type;
}